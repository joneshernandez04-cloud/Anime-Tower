import crypto from 'node:crypto';
import type { TowerQuestion } from '../game/types.ts';
import type {
  InternalTournamentMatchRecord,
  PublicTournamentStateDTO,
  TournamentMatchFinishReason,
  TournamentRepository,
} from './tournamentRepository.ts';

export interface TournamentMatchContext {
  readonly tournamentId: string;
  readonly matchId: string;
  readonly roundNumber: number;
  readonly allowedPlayerIds: readonly [string, string];
  readonly topicId: string;
  readonly towerId: string | null;
  readonly preloadedQuestions: readonly TowerQuestion[];
  readonly roundSeed: string;
}

/**
 * Port interface connecting TournamentCoordinator to RoomManager (Lote 5).
 * Replaceable with an in-memory fake in unit/integration tests.
 */
export interface TournamentMatchRuntime {
  reserveMatchRoom(context: TournamentMatchContext): Promise<{ roomCode: string }>;
  startMatchesSimultaneously(
    params: ReadonlyArray<{
      readonly tournamentId: string;
      readonly matchId: string;
      readonly roomCode: string;
      readonly startAtMs: number;
    }>
  ): Promise<{ failedMatchIds: readonly string[] }>;
  releaseMatchRoom(params: {
    readonly tournamentId: string;
    readonly matchId: string;
    readonly roomCode: string | null;
  }): Promise<void>;
  hasLiveMatch(matchId: string): boolean;
}

export interface TournamentRoundQuestionPacket {
  readonly questions: readonly TowerQuestion[];
  readonly providerVersion: string;
  readonly roundSeed: string;
}

export type TournamentQuestionPreparer = (params: {
  readonly tournamentId: string;
  readonly topicId: string;
  readonly roundNumber: number;
}) => Promise<TournamentRoundQuestionPacket>;

export interface TournamentSchedulerPort {
  schedule(delayMs: number, task: () => void): () => void;
}

export type TournamentCoordinatorEvent =
  | { type: 'round_prepared'; tournamentId: string; roundNumber: number; state: PublicTournamentStateDTO }
  | { type: 'match_assigned'; tournamentId: string; matchId: string; roundNumber: number; roomCode: string; allowedPlayerIds: readonly [string, string] }
  | { type: 'round_started'; tournamentId: string; roundNumber: number; startAtMs: number; matchIds: readonly string[] }
  | { type: 'match_resolved'; tournamentId: string; matchId: string; state: PublicTournamentStateDTO }
  | { type: 'match_suspended'; tournamentId: string; matchId: string; reason: string }
  | { type: 'tournament_completed'; tournamentId: string; championPlayerId: string; state: PublicTournamentStateDTO }
  | { type: 'tournament_cancelled'; tournamentId: string; state: PublicTournamentStateDTO };

export interface TournamentCoordinatorOptions {
  repo: TournamentRepository;
  runtime: TournamentMatchRuntime;
  questionPreparer: TournamentQuestionPreparer;
  now?: () => Date;
  scheduler?: TournamentSchedulerPort;
  onEvent?: (event: TournamentCoordinatorEvent) => void;
  onWarn?: (message: string) => void;
}

function defaultScheduler(): TournamentSchedulerPort {
  return {
    schedule(delayMs: number, task: () => void): () => void {
      const handle = setTimeout(task, Math.max(0, delayMs));
      if (typeof handle.unref === 'function') {
        handle.unref();
      }
      return () => clearTimeout(handle);
    },
  };
}

function cloneQuestions(questions: readonly TowerQuestion[]): TowerQuestion[] {
  return questions.map((q) => structuredClone(q));
}

export class TournamentCoordinator {
  private readonly repo: TournamentRepository;
  private readonly runtime: TournamentMatchRuntime;
  private readonly questionPreparer: TournamentQuestionPreparer;
  private readonly getNow: () => Date;
  private readonly scheduler: TournamentSchedulerPort;
  private readonly onEvent?: (event: TournamentCoordinatorEvent) => void;
  private readonly onWarn?: (message: string) => void;

  /** In-memory check-in presence per matchId (active players who connected to their assigned room). */
  private readonly presenceByMatch = new Map<string, Set<string>>();
  /** One active check-in timer cancel handle per `${tournamentId}:${roundNumber}`. */
  private readonly roundTimers = new Map<string, () => void>();
  /** Prevents concurrent duplicate round preparations within this process. */
  private readonly roundPrepInFlight = new Map<string, Promise<PublicTournamentStateDTO | null>>();

  constructor(options: TournamentCoordinatorOptions) {
    this.repo = options.repo;
    this.runtime = options.runtime;
    this.questionPreparer = options.questionPreparer;
    this.getNow = options.now ?? (() => new Date());
    this.scheduler = options.scheduler ?? defaultScheduler();
    this.onEvent = options.onEvent;
    this.onWarn = options.onWarn;
  }

  private roundKey(tournamentId: string, roundNumber: number): string {
    return `${tournamentId}:${roundNumber}`;
  }

  private cancelRoundTimer(tournamentId: string, roundNumber: number): void {
    const key = this.roundKey(tournamentId, roundNumber);
    const cancel = this.roundTimers.get(key);
    if (cancel) {
      this.roundTimers.delete(key);
      cancel();
    }
  }

  public stop(): void {
    for (const cancel of this.roundTimers.values()) {
      cancel();
    }
    this.roundTimers.clear();
    this.presenceByMatch.clear();
  }

  public getPresentPlayerIds(matchId: string): string[] {
    return [...(this.presenceByMatch.get(matchId) ?? [])];
  }

  private emit(event: TournamentCoordinatorEvent): void {
    try {
      this.onEvent?.(event);
    } catch {
      // Listener errors must never break tournament state transitions.
    }
  }

  public async startTournament(params: {
    tournamentId: string;
    requesterPlayerId: string;
  }): Promise<PublicTournamentStateDTO> {
    const now = this.getNow();
    const state = await this.repo.startTournament({
      tournamentId: params.tournamentId,
      requesterPlayerId: params.requesterPlayerId,
      now,
    });
    const prepared = await this.prepareRound(state.id, 1);
    return prepared ?? state;
  }

  /**
   * Idempotently prepares a round: freezes one shared question packet & deterministic seed
   * in PostgreSQL, reserves a dedicated 2-player Versus room for each real match, and starts
   * the shared 60s check-in window.
   */
  public async prepareRound(
    tournamentId: string,
    roundNumber: number
  ): Promise<PublicTournamentStateDTO | null> {
    const key = this.roundKey(tournamentId, roundNumber);
    const existingFlight = this.roundPrepInFlight.get(key);
    if (existingFlight) {
      return existingFlight;
    }

    const promise = this.prepareRoundInternal(tournamentId, roundNumber).finally(() => {
      this.roundPrepInFlight.delete(key);
    });
    this.roundPrepInFlight.set(key, promise);
    return promise;
  }

  private async prepareRoundInternal(
    tournamentId: string,
    roundNumber: number
  ): Promise<PublicTournamentStateDTO | null> {
    const recovery = await this.repo.getTournamentRecoveryData(tournamentId);
    if (!recovery || recovery.tournament.status !== 'in_progress') {
      return null;
    }

    // Check if round already has frozen questions in PostgreSQL
    const existingRound = await this.repo.getRoundPrivateData(tournamentId, roundNumber);
    let questionsJson: TowerQuestion[];
    let providerVersion: string;
    let roundSeed: string;

    if (
      existingRound &&
      existingRound.questionsJson &&
      existingRound.questionsJson.length > 0 &&
      existingRound.roundSeed
    ) {
      questionsJson = existingRound.questionsJson as TowerQuestion[];
      providerVersion = existingRound.providerVersion ?? 'frozen-v1';
      roundSeed = existingRound.roundSeed;
    } else {
      const prepared = await this.questionPreparer({
        tournamentId,
        topicId: recovery.tournament.topicId,
        roundNumber,
      });
      questionsJson = cloneQuestions(prepared.questions);
      providerVersion = prepared.providerVersion;
      roundSeed =
        prepared.roundSeed ||
        crypto.createHash('sha256').update(`${tournamentId}:r${roundNumber}`).digest('hex').slice(0, 32);
    }

    const now = this.getNow();
    const { round } = await this.repo.ensureRoundPrepared({
      tournamentId,
      roundNumber,
      checkInTimeoutMs: recovery.tournament.noShowTimeoutMs,
      questionsJson,
      providerVersion,
      roundSeed,
      now,
    });

    const matches = await this.repo.listActiveOrCheckInMatches(tournamentId, roundNumber);
    if (matches.length === 0) {
      // Round has no real matches left (e.g., all resolved by BYE/walkover/double_no_show)
      return this.repo.getPublicTournamentState(tournamentId);
    }

    const finalQuestions = (round.questionsJson ?? questionsJson) as TowerQuestion[];
    const finalSeed = round.roundSeed ?? roundSeed;

    for (const match of matches) {
      if (!match.slotAPlayerId || !match.slotBPlayerId) continue;
      if (!match.roomCode) {
        const reserved = await this.runtime.reserveMatchRoom({
          tournamentId,
          matchId: match.id,
          roundNumber,
          allowedPlayerIds: [match.slotAPlayerId, match.slotBPlayerId],
          topicId: recovery.tournament.topicId,
          towerId: recovery.tournament.towerId,
          preloadedQuestions: cloneQuestions(finalQuestions),
          roundSeed: finalSeed,
        });
        await this.repo.assignMatchRoom({
          tournamentId,
          matchId: match.id,
          roomCode: reserved.roomCode,
          now,
        });
        this.emit({
          type: 'match_assigned',
          tournamentId,
          matchId: match.id,
          roundNumber,
          roomCode: reserved.roomCode,
          allowedPlayerIds: [match.slotAPlayerId, match.slotBPlayerId],
        });
      }
      if (!this.presenceByMatch.has(match.id)) {
        this.presenceByMatch.set(match.id, new Set());
      }
    }

    // Schedule single check-in deadline timer for this round
    if (round.status === 'check_in' && round.checkInDeadlineAt && !this.roundTimers.has(keyFor(tournamentId, roundNumber))) {
      const deadlineMs = Date.parse(round.checkInDeadlineAt);
      const delayMs = Math.max(0, deadlineMs - now.getTime());
      const cancel = this.scheduler.schedule(delayMs, () => {
        void this.resolveCheckInDeadline(tournamentId, roundNumber);
      });
      this.roundTimers.set(keyFor(tournamentId, roundNumber), cancel);
    }

    const state = await this.repo.getPublicTournamentState(tournamentId);
    if (state) {
      this.emit({
        type: 'round_prepared',
        tournamentId,
        roundNumber,
        state,
      });
    }
    return state;
  }

  /**
   * Registers a player's presence inside their assigned match room during check-in.
   * If ALL real matches in the round now have both participants present, starts all
   * matches simultaneously right away with the same logical startAtMs.
   */
  public async registerPresence(params: {
    tournamentId: string;
    matchId: string;
    playerId: string;
  }): Promise<{ accepted: boolean; roundStarted: boolean }> {
    const recovery = await this.repo.getTournamentRecoveryData(params.tournamentId);
    if (!recovery || recovery.tournament.status !== 'in_progress') {
      return { accepted: false, roundStarted: false };
    }

    const match = recovery.matches.find((m) => m.id === params.matchId);
    if (!match || (match.status !== 'check_in' && match.status !== 'ready')) {
      return { accepted: false, roundStarted: false };
    }
    if (
      params.playerId !== match.slotAPlayerId &&
      params.playerId !== match.slotBPlayerId
    ) {
      return { accepted: false, roundStarted: false };
    }

    let set = this.presenceByMatch.get(match.id);
    if (!set) {
      set = new Set();
      this.presenceByMatch.set(match.id, set);
    }
    set.add(params.playerId);

    const roundMatches = await this.repo.listActiveOrCheckInMatches(
      params.tournamentId,
      match.roundNumber
    );
    const checkInMatches = roundMatches.filter(
      (m) => m.status === 'check_in' || m.status === 'ready'
    );
    if (checkInMatches.length === 0) {
      return { accepted: true, roundStarted: false };
    }

    const allReady = checkInMatches.every((m) => {
      const p = this.presenceByMatch.get(m.id);
      return Boolean(
        p &&
          m.slotAPlayerId &&
          m.slotBPlayerId &&
          p.has(m.slotAPlayerId) &&
          p.has(m.slotBPlayerId)
      );
    });

    if (allReady) {
      await this.startMatchesBatch(params.tournamentId, match.roundNumber, checkInMatches);
      return { accepted: true, roundStarted: true };
    }

    return { accepted: true, roundStarted: false };
  }

  /**
   * Resolves the shared check-in deadline (60s):
   * - Both present -> start together with identical startAtMs.
   * - One present -> walkover (no_show) for the present player.
   * - Neither present -> double_no_show (both eliminated, recursive propagation).
   */
  public async resolveCheckInDeadline(
    tournamentId: string,
    roundNumber: number
  ): Promise<void> {
    this.cancelRoundTimer(tournamentId, roundNumber);

    const round = await this.repo.getRoundPrivateData(tournamentId, roundNumber);
    if (!round || round.status !== 'check_in') return;

    const pendingMatches = await this.repo.listActiveOrCheckInMatches(
      tournamentId,
      roundNumber
    );
    const checkInMatches = pendingMatches.filter(
      (m) => m.status === 'check_in' || m.status === 'ready'
    );
    if (checkInMatches.length === 0) return;

    const readyToStart: InternalTournamentMatchRecord[] = [];
    const now = this.getNow();

    for (const match of checkInMatches) {
      const present = this.presenceByMatch.get(match.id) ?? new Set<string>();
      const hasA = Boolean(match.slotAPlayerId && present.has(match.slotAPlayerId));
      const hasB = Boolean(match.slotBPlayerId && present.has(match.slotBPlayerId));

      if (hasA && hasB) {
        readyToStart.push(match);
      } else if (hasA && match.slotAPlayerId) {
        await this.runtime.releaseMatchRoom({
          tournamentId,
          matchId: match.id,
          roomCode: match.roomCode,
        });
        const res = await this.repo.recordMatchResolution({
          tournamentId,
          matchId: match.id,
          outcome: 'walkover',
          winnerPlayerId: match.slotAPlayerId,
          loserPlayerId: match.slotBPlayerId,
          finishReason: 'no_show',
          now,
        });
        await this.handleResolutionOutcome(tournamentId, match.id, res);
      } else if (hasB && match.slotBPlayerId) {
        await this.runtime.releaseMatchRoom({
          tournamentId,
          matchId: match.id,
          roomCode: match.roomCode,
        });
        const res = await this.repo.recordMatchResolution({
          tournamentId,
          matchId: match.id,
          outcome: 'walkover',
          winnerPlayerId: match.slotBPlayerId,
          loserPlayerId: match.slotAPlayerId,
          finishReason: 'no_show',
          now,
        });
        await this.handleResolutionOutcome(tournamentId, match.id, res);
      } else {
        await this.runtime.releaseMatchRoom({
          tournamentId,
          matchId: match.id,
          roomCode: match.roomCode,
        });
        const res = await this.repo.recordMatchResolution({
          tournamentId,
          matchId: match.id,
          outcome: 'double_no_show',
          finishReason: 'double_no_show',
          now,
        });
        await this.handleResolutionOutcome(tournamentId, match.id, res);
      }
      this.presenceByMatch.delete(match.id);
    }

    if (readyToStart.length > 0) {
      await this.startMatchesBatch(tournamentId, roundNumber, readyToStart);
    }
  }

  private async startMatchesBatch(
    tournamentId: string,
    roundNumber: number,
    matches: readonly InternalTournamentMatchRecord[]
  ): Promise<void> {
    this.cancelRoundTimer(tournamentId, roundNumber);
    const startAt = this.getNow();
    const startAtMs = startAt.getTime();

    const batch = matches
      .filter((m): m is InternalTournamentMatchRecord & { roomCode: string } =>
        Boolean(m.roomCode)
      )
      .map((m) => ({
        tournamentId,
        matchId: m.id,
        roomCode: m.roomCode,
        startAtMs,
      }));

    if (batch.length === 0) return;

    const { failedMatchIds } = await this.runtime.startMatchesSimultaneously(batch);
    const failedSet = new Set(failedMatchIds);

    const startedIds = batch
      .filter((b) => !failedSet.has(b.matchId))
      .map((b) => b.matchId);

    if (startedIds.length > 0) {
      await this.repo.markRoundPlaying({
        tournamentId,
        roundNumber,
        matchIds: startedIds,
        startedAt: startAt,
      });
      this.emit({
        type: 'round_started',
        tournamentId,
        roundNumber,
        startAtMs,
        matchIds: startedIds,
      });
    }

    for (const failedId of failedSet) {
      await this.repo.markMatchSuspended({
        tournamentId,
        matchId: failedId,
        reason: 'start_batch_failure',
        now: startAt,
      });
      this.emit({
        type: 'match_suspended',
        tournamentId,
        matchId: failedId,
        reason: 'start_batch_failure',
      });
    }
  }

  /**
   * Authoritative match completion callback from VersusMatchEngine / RoomManager.
   * Rejects ties in tournament mode (never forces a winner by RNG or artificial score).
   */
  public async handleMatchFinished(params: {
    tournamentId: string;
    matchId: string;
    isTie: boolean;
    winnerPlayerId: string | null;
    loserPlayerId?: string | null;
    finishReason: Extract<TournamentMatchFinishReason, 'versus_win' | 'forfeit'>;
  }): Promise<{ applied: boolean; suspendedDueToTie: boolean }> {
    const now = this.getNow();
    if (params.isTie || !params.winnerPlayerId) {
      this.onWarn?.(
        `Tournament match ${params.matchId} reported tie/empty winner; marking suspended (never fabricating a winner).`
      );
      await this.repo.markMatchSuspended({
        tournamentId: params.tournamentId,
        matchId: params.matchId,
        reason: 'unexpected_tie_result',
        now,
      });
      this.emit({
        type: 'match_suspended',
        tournamentId: params.tournamentId,
        matchId: params.matchId,
        reason: 'unexpected_tie_result',
      });
      return { applied: false, suspendedDueToTie: true };
    }

    const recovery = await this.repo.getTournamentRecoveryData(params.tournamentId);
    const match = recovery?.matches.find((m) => m.id === params.matchId);
    if (match?.roomCode) {
      await this.runtime.releaseMatchRoom({
        tournamentId: params.tournamentId,
        matchId: params.matchId,
        roomCode: match.roomCode,
      });
    }
    this.presenceByMatch.delete(params.matchId);

    const res = await this.repo.recordMatchResolution({
      tournamentId: params.tournamentId,
      matchId: params.matchId,
      outcome: 'completed',
      winnerPlayerId: params.winnerPlayerId,
      loserPlayerId: params.loserPlayerId,
      finishReason: params.finishReason,
      now,
    });
    await this.handleResolutionOutcome(params.tournamentId, params.matchId, res);
    return { applied: res.applied, suspendedDueToTie: false };
  }

  private async handleResolutionOutcome(
    tournamentId: string,
    matchId: string,
    res: Awaited<ReturnType<TournamentRepository['recordMatchResolution']>>
  ): Promise<void> {
    if (!res.applied) return;

    this.emit({
      type: 'match_resolved',
      tournamentId,
      matchId,
      state: res.state,
    });

    if (res.tournamentStatus === 'completed' && res.championPlayerId) {
      this.emit({
        type: 'tournament_completed',
        tournamentId,
        championPlayerId: res.championPlayerId,
        state: res.state,
      });
      return;
    }

    if (res.tournamentStatus === 'cancelled') {
      this.emit({
        type: 'tournament_cancelled',
        tournamentId,
        state: res.state,
      });
      return;
    }

    if (res.roundCompleted && res.nextRoundNumber !== null) {
      await this.prepareRound(tournamentId, res.nextRoundNumber);
    }
  }

  /**
   * Startup recovery for in_progress tournaments after a server restart:
   * - Restores check-in deadlines (or resolves expired ones immediately).
   * - Marks orphaned active matches whose live engine disappeared as 'suspended'
   *   (never awards an automatic victory on restart).
   */
  public async recoverInProgressTournaments(): Promise<{
    recoveredTournamentIds: string[];
    suspendedMatchIds: string[];
    resolvedDeadlineRounds: Array<{ tournamentId: string; roundNumber: number }>;
  }> {
    const inProgress = await this.repo.listInProgressTournaments();
    const recoveredTournamentIds: string[] = [];
    const suspendedMatchIds: string[] = [];
    const resolvedDeadlineRounds: Array<{ tournamentId: string; roundNumber: number }> = [];
    const now = this.getNow();

    for (const t of inProgress) {
      recoveredTournamentIds.push(t.id);
      const recovery = await this.repo.getTournamentRecoveryData(t.id);
      if (!recovery) continue;

      for (const match of recovery.matches) {
        if (match.status === 'active' && !this.runtime.hasLiveMatch(match.id)) {
          const suspended = await this.repo.markMatchSuspended({
            tournamentId: t.id,
            matchId: match.id,
            reason: 'server_restart_engine_lost',
            now,
          });
          if (suspended) {
            suspendedMatchIds.push(match.id);
            this.emit({
              type: 'match_suspended',
              tournamentId: t.id,
              matchId: match.id,
              reason: 'server_restart_engine_lost',
            });
          }
        }
      }

      const activeRound = recovery.rounds.find((r) => r.roundNumber === t.currentRound);
      if (activeRound && activeRound.status === 'check_in' && activeRound.checkInDeadlineAt) {
        const deadlineMs = Date.parse(activeRound.checkInDeadlineAt);
        if (now.getTime() >= deadlineMs) {
          await this.resolveCheckInDeadline(t.id, activeRound.roundNumber);
          resolvedDeadlineRounds.push({
            tournamentId: t.id,
            roundNumber: activeRound.roundNumber,
          });
        } else {
          const delayMs = deadlineMs - now.getTime();
          const key = this.roundKey(t.id, activeRound.roundNumber);
          if (!this.roundTimers.has(key)) {
            const cancel = this.scheduler.schedule(delayMs, () => {
              void this.resolveCheckInDeadline(t.id, activeRound.roundNumber);
            });
            this.roundTimers.set(key, cancel);
          }
        }
      }
    }

    return {
      recoveredTournamentIds,
      suspendedMatchIds,
      resolvedDeadlineRounds,
    };
  }
}

function keyFor(tournamentId: string, roundNumber: number): string {
  return `${tournamentId}:${roundNumber}`;
}
