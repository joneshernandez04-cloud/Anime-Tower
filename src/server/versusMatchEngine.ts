import { validateAnswerLocally } from '../game/matcher.ts';
import {
  calculateLevelScore,
  QUESTION_TIME_LIMIT_SECONDS,
} from '../game/scoring.ts';
import {
  VERSUS_REVEAL_SCHEDULE,
  computeVersusRevealDurationMs,
} from '../game/versusRevealSchedule.ts';
import type { OnlineOutcomeStatus } from '../game/economyRules.ts';
import type {
  OnlineRoomPlayer,
  OnlineRoomResult,
  OnlineRoomUsedAnswer,
  ServerRoomMessage,
  VersusMatchPhase,
  VersusPlayerParticipationState,
  VersusPlayerPublicState,
  VersusPublicState,
  VersusRoundRevealState,
  VersusSealedGroup,
  VersusLostRoundPlayerAnswer,
  VersusLostRoundRecord,
} from '../game/roomTypes.ts';
import type {
  SurvivalSeatSlot,
  TowerQuestion,
  UsedAnswerRecord,
  ValidationResult,
} from '../game/types.ts';
import type { AiQuestionBankIndex } from './aiQuestionBankService.ts';
import {
  generateInfiniteNextQuestionsWithAI,
  validateAnswerWithAI,
} from './geminiService.ts';
import type {
  RecordPlayerQuestionInput,
  RecordQuestionOutcomeInput,
} from './questionAnalyticsService.ts';
import { evaluateRoundEliminations } from './versusRanking.ts';
import {
  getReferenceAnswersForReveal,
  toPublicVersusQuestion,
  VersusInfiniteQuestionQueue,
} from './versusQuestionProvider.ts';

export const MAX_VERSUS_LATENCY_COMPENSATION_MS = 10_000;

export interface VersusEnginePlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId: string;
  isHost: boolean;
  connected: boolean;
  accountPlayerId: string | null;
  participationState: VersusPlayerParticipationState;
  currentFloor: number;
  hasSolvedCurrentRound: boolean;
  isValidatingCurrentRound: boolean;
  submissionSeq: number;
  latencyCompensatedMs: number;
  wrongAttemptsCurrentRound: number;
  solvedRecord: UsedAnswerRecord | null;
  answeredAtMs: number | null;
  eliminatedAtRound: number | null;
  eliminatedAtOrder: number | null;
  placement: number | null;
  won: boolean;
  score: number;
  correctAnswers: number;
  wrongAttempts: number;
  currentStreak: number;
  bestStreak: number;
  fastestSeconds: number | null;
  wins: number;
  rematchVote: 'pending' | 'accepted' | 'declined';
  hasLeftSpectator: boolean;
  outcomeStatus: OnlineOutcomeStatus;
}

export interface VersusEngineCallbacks {
  onStateChanged: () => void;
  onPrivatePlayerMessage: (playerId: string, message: ServerRoomMessage) => void;
  onMatchStarted?: () => void;
  onMatchFinished: (params: {
    orderedPlayers: VersusEnginePlayer[];
    winnerId: string | null;
    winnerIds: string[];
    isTie: boolean;
    finishReason: 'elimination' | 'tie' | 'forfeit' | 'disconnect';
    decisiveFloor: number;
    decisivePrompt: string;
    roundNumber: number;
  }) => void;
  onKickNonRematchPlayers: (playerIds: string[], reason: string) => void;
  onHostChanged: (newHostPlayerId: string) => void;
  onReturnToLobby: () => void;
  onRoomClosed: (reason: string) => void;
}

export interface VersusMatchEngineOptions {
  topicId: string;
  topicName: string;
  useAi?: boolean;
  recentPrompts?: string[];
  introDurationMs?: number;
  roundDurationMs?: number;
  revealDurationMs?: number;
  rematchDurationMs?: number;
  maxLatencyCompensationMs?: number;
  matchKey?: string;
  getDynamicAliasesForTopic?: (
    topicId: string
  ) => ReadonlyMap<string, readonly string[]> | undefined;
  onQuestionAnalytics?: (event: RecordQuestionOutcomeInput) => void;
  onPlayerQuestion?: (event: RecordPlayerQuestionInput) => void;
  validateAnswer?: typeof validateAnswerWithAI;
  generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
  aiQuestionBankIndex?: AiQuestionBankIndex;
  onAiBankQuestionServed?: (info: { topicId: string; questionKey: string }) => void;
  /**
   * Maximum Sudden Death rounds before declaring a tie (rule T3.5).
   * - Omitted / undefined: 3 (default for normal Versus Online).
   * - Positive integer: custom cap.
   * - null: unlimited Sudden Death (used exclusively by Online Tournaments).
   */
  maxSuddenDeathRounds?: number | null;
  questionQueue?: VersusInfiniteQuestionQueue;
  callbacks: VersusEngineCallbacks;
}

const DEFAULT_INTRO_MS = 3_000;
const DEFAULT_ROUND_MS = QUESTION_TIME_LIMIT_SECONDS * 1_000;
const DEFAULT_REVEAL_MS = 4_000;
const DEFAULT_REMATCH_MS = 20_000;

export class VersusMatchEngine {
  private matchPhase: VersusMatchPhase = 'lobby';
  private matchSeq = 0;
  private roundId = 0;
  private currentFloor = 1;
  private isSuddenDeath = false;
  private suddenDeathRound = 0;
  private eliminationOrderCounter = 0;

  private topicId: string;
  private topicName: string;
  private readonly useAi: boolean;
  private readonly introDurationMs: number;
  private readonly roundDurationMs: number;
  /** Explicit override for tests; when null, duration is computed dynamically per round */
  private readonly revealDurationOverrideMs: number | null;
  private readonly rematchDurationMs: number | null;
  private readonly maxLatencyCompensationMs: number;
  private readonly maxSuddenDeathRounds: number | null;
  private readonly matchKey: string | null;
  private readonly getDynamicAliasesForTopic?: (
    topicId: string
  ) => ReadonlyMap<string, readonly string[]> | undefined;
  private readonly onQuestionAnalytics?: (event: RecordQuestionOutcomeInput) => void;
  private readonly onPlayerQuestion?: (event: RecordPlayerQuestionInput) => void;
  private readonly validateAnswerFn: typeof validateAnswerWithAI;
  private readonly generateInfiniteNextFn: typeof generateInfiniteNextQuestionsWithAI;
  private readonly aiQuestionBankIndex?: AiQuestionBankIndex;
  private readonly onAiBankQuestionServed?: (info: {
    topicId: string;
    questionKey: string;
  }) => void;
  private questionQueue: VersusInfiniteQuestionQueue;
  private readonly callbacks: VersusEngineCallbacks;

  private introEndsAt: number | null = null;
  private roundStartedAtMs: number | null = null;
  private roundEndsAt: number | null = null;
  private revealEndsAt: number | null = null;
  private rematchEndsAt: number | null = null;

  private players: VersusEnginePlayer[] = [];
  private participantsArchive: VersusEnginePlayer[] = [];
  private globalUsedAnswers: UsedAnswerRecord[] = [];
  private publicUsedAnswers: OnlineRoomUsedAnswer[] = [];
  private askedPromptsInMatch: string[] = [];
  private currentQuestion: TowerQuestion | null = null;
  private currentOpaqueQuestionId: string | null = null;
  private lastReveal: VersusRoundRevealState | null = null;
  private lastResult: OnlineRoomResult | null = null;
  private lostRounds: VersusLostRoundRecord[] = [];
  private isTie = false;
  private winnerPlayerIds: string[] = [];
  private hasWinner = false;
  private pendingMatchFinished = false;

  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private roundTimer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  private rematchTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: VersusMatchEngineOptions) {
    this.topicId = options.topicId;
    this.topicName = options.topicName;
    this.useAi = options.useAi !== false;
    this.introDurationMs = Math.max(0, options.introDurationMs ?? DEFAULT_INTRO_MS);
    this.roundDurationMs = Math.max(50, options.roundDurationMs ?? DEFAULT_ROUND_MS);
    this.revealDurationOverrideMs =
      options.revealDurationMs !== undefined
        ? Math.max(0, options.revealDurationMs)
        : null;
    this.rematchDurationMs =
      options.rematchDurationMs !== undefined
        ? Math.max(100, options.rematchDurationMs)
        : null;
    this.maxLatencyCompensationMs = Math.max(
      0,
      options.maxLatencyCompensationMs ?? MAX_VERSUS_LATENCY_COMPENSATION_MS
    );
    if (options.maxSuddenDeathRounds === undefined) {
      this.maxSuddenDeathRounds = 3;
    } else if (options.maxSuddenDeathRounds === null) {
      this.maxSuddenDeathRounds = null;
    } else if (
      Number.isInteger(options.maxSuddenDeathRounds) &&
      options.maxSuddenDeathRounds >= 1
    ) {
      this.maxSuddenDeathRounds = options.maxSuddenDeathRounds;
    } else {
      throw new Error(
        `Invalid maxSuddenDeathRounds: expected positive integer or null (got ${String(options.maxSuddenDeathRounds)}).`
      );
    }
    this.matchKey = options.matchKey ?? null;
    this.getDynamicAliasesForTopic = options.getDynamicAliasesForTopic;
    this.onQuestionAnalytics = options.onQuestionAnalytics;
    this.onPlayerQuestion = options.onPlayerQuestion;
    this.validateAnswerFn = options.validateAnswer ?? validateAnswerWithAI;
    this.generateInfiniteNextFn =
      options.generateInfiniteNext ?? generateInfiniteNextQuestionsWithAI;
    this.aiQuestionBankIndex = options.aiQuestionBankIndex;
    this.onAiBankQuestionServed = options.onAiBankQuestionServed;
    this.questionQueue =
      options.questionQueue ??
      new VersusInfiniteQuestionQueue({
        topicId: this.topicId,
        useAi: this.useAi,
        recentPrompts: options.recentPrompts,
        generateInfiniteNext: this.generateInfiniteNextFn,
        aiQuestionBankIndex: this.aiQuestionBankIndex,
        onAiBankQuestionServed: this.onAiBankQuestionServed,
      });
    this.callbacks = options.callbacks;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAllTimers();
    this.questionQueue.dispose();
    this.matchPhase = 'closed';
  }

  public getPhase(): VersusMatchPhase {
    return this.matchPhase;
  }

  public getRoundId(): number {
    return this.roundId;
  }

  public getCurrentFloor(): number {
    return this.currentFloor;
  }

  public getIsSuddenDeath(): boolean {
    return this.isSuddenDeath;
  }

  public getGlobalUsedAnswers(): readonly UsedAnswerRecord[] {
    return this.globalUsedAnswers;
  }

  public getRecentPrompts(): string[] {
    return this.questionQueue.getRecentPrompts();
  }

  public getPlayers(): readonly VersusEnginePlayer[] {
    return this.players;
  }

  public getParticipantsArchive(): readonly VersusEnginePlayer[] {
    return this.participantsArchive;
  }

  public getResult(): OnlineRoomResult | null {
    return this.lastResult;
  }

  public getPlayerById(playerId: string): VersusEnginePlayer | undefined {
    return (
      this.players.find((p) => p.id === playerId) ??
      this.participantsArchive.find((p) => p.id === playerId)
    );
  }

  public hasPlayerLeftSpectator(playerId: string): boolean {
    return Boolean(this.getPlayerById(playerId)?.hasLeftSpectator);
  }

  public startMatch(
    roomPlayers: Array<{
      id: string;
      slot: SurvivalSeatSlot;
      name: string;
      avatarId: string;
      isHost: boolean;
      connected: boolean;
      accountPlayerId: string | null;
      wins: number;
    }>,
    topicId: string,
    topicName: string
  ): boolean {
    if (this.disposed) return false;
    if (roomPlayers.length < 2 || roomPlayers.length > 4) return false;
    if (this.matchPhase !== 'lobby' && this.matchPhase !== 'podium') return false;

    this.clearAllTimers();
    if (topicId !== this.topicId) {
      const prevRecent = this.questionQueue.getRecentPrompts();
      this.questionQueue.dispose();
      this.questionQueue = new VersusInfiniteQuestionQueue({
        topicId,
        useAi: this.useAi,
        recentPrompts: prevRecent,
        generateInfiniteNext: this.generateInfiniteNextFn,
        aiQuestionBankIndex: this.aiQuestionBankIndex,
        onAiBankQuestionServed: this.onAiBankQuestionServed,
      });
    } else if (this.roundId > 0) {
      const prevRecent = this.questionQueue.getRecentPrompts();
      this.questionQueue.dispose();
      this.questionQueue = new VersusInfiniteQuestionQueue({
        topicId,
        useAi: this.useAi,
        recentPrompts: prevRecent,
        generateInfiniteNext: this.generateInfiniteNextFn,
        aiQuestionBankIndex: this.aiQuestionBankIndex,
        onAiBankQuestionServed: this.onAiBankQuestionServed,
      });
    }

    this.topicId = topicId;
    this.topicName = topicName;
    this.matchSeq += 1;
    this.roundId = 0;
    this.currentFloor = 1;
    this.isSuddenDeath = false;
    this.suddenDeathRound = 0;
    this.eliminationOrderCounter = 0;
    this.globalUsedAnswers = [];
    this.publicUsedAnswers = [];
    this.askedPromptsInMatch = [];
    this.currentQuestion = null;
    this.currentOpaqueQuestionId = null;
    this.lastReveal = null;
    this.lastResult = null;
    this.lostRounds = [];
    this.isTie = false;
    this.winnerPlayerIds = [];
    this.hasWinner = false;
    this.pendingMatchFinished = false;
    this.introEndsAt = null;
    this.roundEndsAt = null;
    this.revealEndsAt = null;
    this.rematchEndsAt = null;

    this.players = roomPlayers.map((rp) => ({
      id: rp.id,
      slot: rp.slot,
      name: rp.name,
      avatarId: rp.avatarId,
      isHost: rp.isHost,
      connected: rp.connected,
      accountPlayerId: rp.accountPlayerId,
      participationState: 'active',
      currentFloor: 1,
      hasSolvedCurrentRound: false,
      isValidatingCurrentRound: false,
      submissionSeq: 0,
      latencyCompensatedMs: 0,
      wrongAttemptsCurrentRound: 0,
      solvedRecord: null,
      answeredAtMs: null,
      eliminatedAtRound: null,
      eliminatedAtOrder: null,
      placement: null,
      won: false,
      score: 0,
      correctAnswers: 0,
      wrongAttempts: 0,
      currentStreak: 0,
      bestStreak: 0,
      fastestSeconds: null,
      wins: rp.wins,
      rematchVote: 'pending',
      hasLeftSpectator: false,
      outcomeStatus: 'completed',
    }));

    this.participantsArchive = [...this.players];
    this.callbacks.onMatchStarted?.();

    if (this.introDurationMs === 0) {
      this.openNextRound();
      return true;
    }

    this.matchPhase = 'intro';
    this.introEndsAt = Date.now() + this.introDurationMs;
    this.callbacks.onStateChanged();

    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      if (this.disposed || this.matchPhase !== 'intro') return;
      this.openNextRound();
    }, this.introDurationMs);

    return true;
  }

  public async submitAnswer(
    playerId: string,
    roundId: number,
    rawAnswer: string
  ): Promise<{ accepted: boolean; reason?: string }> {
    if (this.disposed) return { accepted: false, reason: 'ROOM_CLOSED' };
    if (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death') {
      return { accepted: false, reason: 'ROUND_NOT_OPEN' };
    }
    if (roundId !== this.roundId) {
      return { accepted: false, reason: 'STALE_ROUND' };
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.hasLeftSpectator) {
      return { accepted: false, reason: 'PLAYER_NOT_FOUND' };
    }
    if (player.participationState !== 'active') {
      return { accepted: false, reason: 'PLAYER_NOT_ACTIVE' };
    }
    if (player.hasSolvedCurrentRound) {
      return { accepted: false, reason: 'ALREADY_SOLVED' };
    }
    if (player.isValidatingCurrentRound) {
      return { accepted: false, reason: 'VALIDATION_IN_PROGRESS' };
    }

    const now = Date.now();
    const effectiveDeadline = this.getEffectiveDeadline(player);
    if (effectiveDeadline !== null && now > effectiveDeadline) {
      return { accepted: false, reason: 'ROUND_EXPIRED' };
    }

    const trimmed = typeof rawAnswer === 'string' ? rawAnswer.trim().slice(0, 140) : '';
    if (!trimmed) {
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'versus:answer-feedback',
        roundId,
        status: 'invalid',
        message: 'Escribe una respuesta antes de confirmar.',
      });
      return { accepted: false, reason: 'EMPTY_ANSWER' };
    }

    const question = this.currentQuestion;
    if (!question) {
      return { accepted: false, reason: 'ROUND_NOT_OPEN' };
    }

    const dynamicAliasesByCanonicalId = this.getDynamicAliasesForTopic?.(
      question.topicId
    );

    // 1. Instant synchronous local validation (zero latency compensation needed)
    const localVerdict = validateAnswerLocally(
      trimmed,
      question,
      this.globalUsedAnswers,
      { dynamicAliasesByCanonicalId }
    );
    if (localVerdict) {
      this.applyValidationVerdict(player, question, trimmed, now, localVerdict);
      return { accepted: true };
    }

    // 2. Async Gemini validation with per-player lock, sequence guard, and capped latency compensation
    player.submissionSeq += 1;
    const capturedSeq = player.submissionSeq;
    const capturedMatchSeq = this.matchSeq;
    const capturedRoundId = this.roundId;
    const submittedAt = now;
    player.isValidatingCurrentRound = true;
    this.callbacks.onStateChanged();

    let verdict: ValidationResult;
    try {
      verdict = await this.validateAnswerFn({
        userAnswer: trimmed,
        question,
        usedAnswers: this.globalUsedAnswers,
        confidenceThreshold: 0.72,
        dynamicAliasesByCanonicalId,
        learningContext: {
          accountPlayerId: player.accountPlayerId ?? null,
          verifiedMatchKey: this.matchKey
            ? `${this.matchKey}:m${this.matchSeq}`
            : null,
        },
      });
    } catch {
      verdict = {
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: 0,
        reason:
          'Error temporal de conexión con el validador IA. Puedes reintentar sin penalización.',
        alreadyUsed: false,
        source: 'local',
        connectionError: true,
      };
    }

    // Guard against stale/closed round, rematch, or superseded submission.
    // Never mutate player.isValidatingCurrentRound here, as a newer round/submission
    // may already be validating in flight on the same reused player object.
    if (
      this.disposed ||
      this.matchSeq !== capturedMatchSeq ||
      this.roundId !== capturedRoundId ||
      player.submissionSeq !== capturedSeq ||
      (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death')
    ) {
      return { accepted: false, reason: 'STALE_VALIDATION' };
    }

    const resolvedAt = Date.now();
    const actualLatencyMs = Math.max(0, resolvedAt - submittedAt);
    const remainingCap = Math.max(
      0,
      this.maxLatencyCompensationMs - player.latencyCompensatedMs
    );
    player.latencyCompensatedMs += Math.min(actualLatencyMs, remainingCap);
    player.isValidatingCurrentRound = false;

    this.applyValidationVerdict(player, question, trimmed, submittedAt, verdict);
    return { accepted: true };
  }

  private applyValidationVerdict(
    player: VersusEnginePlayer,
    question: TowerQuestion,
    rawInput: string,
    submittedAtMs: number,
    verdict: ValidationResult
  ): void {
    if (verdict.connectionError) {
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'versus:answer-feedback',
        roundId: this.roundId,
        status: 'error',
        message:
          verdict.reason ||
          'Error temporal de conexión con el validador IA. Intenta de nuevo.',
      });
      this.evaluateRoundCloseAfterAsync();
      return;
    }

    if (verdict.alreadyUsed) {
      player.wrongAttempts += 1;
      player.wrongAttemptsCurrentRound += 1;
      player.currentStreak = 0;
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'versus:answer-feedback',
        roundId: this.roundId,
        status: 'duplicate',
        message:
          verdict.reason ||
          'Esa respuesta ya fue sellada globalmente en esta torre.',
      });
      this.evaluateRoundCloseAfterAsync();
      return;
    }

    if (!verdict.isValid) {
      player.wrongAttempts += 1;
      player.wrongAttemptsCurrentRound += 1;
      player.currentStreak = 0;
      this.emitQuestionAnalyticsSafe({
        eventId: `vs:${this.matchKey ?? 'room'}:m${this.matchSeq}:r${this.roundId}:p${player.id}:w${player.wrongAttemptsCurrentRound}`,
        question,
        floor: question.level,
        trustLevel: 'server_verified',
        outcome: 'wrong',
        canonicalId: null,
        responseTimeMs:
          this.roundStartedAtMs !== null
            ? Math.max(0, submittedAtMs - this.roundStartedAtMs)
            : null,
      });
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'versus:answer-feedback',
        roundId: this.roundId,
        status: 'invalid',
        message: verdict.reason || 'Respuesta incorrecta. ¡Sigue intentando!',
      });
      this.evaluateRoundCloseAfterAsync();
      return;
    }

    // ACCEPTED ANSWER! Lock this player for the rest of the round (keep provisional until reveal)
    const roundDeadline = this.roundEndsAt ?? submittedAtMs;
    const remainingMs = Math.max(0, roundDeadline - submittedAtMs);
    const remainingSec = Math.ceil(remainingMs / 1000);
    const usedSec = Math.max(1, QUESTION_TIME_LIMIT_SECONDS - remainingSec);
    const breakdown = calculateLevelScore(question.level, remainingSec);
    const knownEntry = question.knownAnswers.find(
      (k) => k.canonicalId === verdict.canonicalId
    );

    player.hasSolvedCurrentRound = true;
    player.answeredAtMs = submittedAtMs;
    player.solvedRecord = {
      level: question.level,
      canonicalId: verdict.canonicalId,
      canonicalName: verdict.canonicalAnswer,
      rawInput,
      aliases: knownEntry?.aliases ?? [],
      questionPrompt: question.prompt,
    };
    player.correctAnswers += 1;
    player.currentStreak += 1;
    player.bestStreak = Math.max(player.bestStreak, player.currentStreak);
    player.score += breakdown.totalPoints;
    player.fastestSeconds =
      player.fastestSeconds === null
        ? usedSec
        : Math.min(player.fastestSeconds, usedSec);

    this.emitQuestionAnalyticsSafe({
      eventId: `vs:${this.matchKey ?? 'room'}:m${this.matchSeq}:r${this.roundId}:p${player.id}:ok`,
      question,
      floor: question.level,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: verdict.canonicalId || null,
      responseTimeMs:
        this.roundStartedAtMs !== null
          ? Math.max(0, submittedAtMs - this.roundStartedAtMs)
          : null,
    });

    this.callbacks.onPrivatePlayerMessage(player.id, {
      type: 'versus:answer-feedback',
      roundId: this.roundId,
      status: 'accepted',
      message: `¡Aceptada! ${verdict.canonicalAnswer}`,
      canonicalAnswer: verdict.canonicalAnswer,
      points: breakdown.totalPoints,
    });

    const activePlayers = this.getActivePlayers();
    const isSuddenDeathWin =
      this.isSuddenDeath || this.matchPhase === 'sudden_death';
    if (
      isSuddenDeathWin ||
      (activePlayers.length > 0 && activePlayers.every((p) => p.hasSolvedCurrentRound))
    ) {
      this.closeRoundAndReveal();
    } else {
      this.evaluateRoundCloseAfterAsync();
    }
  }

  private evaluateRoundCloseAfterAsync(): void {
    const now = Date.now();
    if (this.roundEndsAt !== null && now >= this.roundEndsAt) {
      this.handleRoundDeadlineReached();
    } else {
      this.callbacks.onStateChanged();
    }
  }

  public forfeitPlayer(playerId: string): boolean {
    if (this.disposed || this.pendingMatchFinished) return false;
    if (
      this.matchPhase !== 'intro' &&
      this.matchPhase !== 'round_open' &&
      this.matchPhase !== 'sudden_death' &&
      this.matchPhase !== 'round_reveal'
    ) {
      return false;
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.participationState !== 'active') return false;

    this.eliminatePlayerByAbandon(player, 'forfeit');
    return true;
  }

  public handlePlayerLeave(playerId: string): boolean {
    if (this.disposed) return false;
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;

    player.connected = false;

    if (this.matchPhase === 'podium') {
      player.rematchVote = 'declined';
      player.hasLeftSpectator = true;
      this.evaluateEarlyRematch();
      return true;
    }

    // Preserve already-decided outcome in round_reveal OR already-solved answer in current round
    if (
      this.pendingMatchFinished ||
      ((this.matchPhase === 'round_open' || this.matchPhase === 'sudden_death') &&
        player.hasSolvedCurrentRound)
    ) {
      player.hasLeftSpectator = true;
      this.callbacks.onStateChanged();
      return true;
    }

    if (player.participationState === 'active') {
      this.eliminatePlayerByAbandon(player, 'disconnect');
      return true;
    }

    player.hasLeftSpectator = true;
    this.callbacks.onStateChanged();
    return true;
  }

  public spectateLeave(playerId: string): boolean {
    if (this.disposed) return false;
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;
    if (player.participationState === 'active') return false;

    player.hasLeftSpectator = true;
    player.connected = false;
    if (this.matchPhase === 'podium') {
      player.rematchVote = 'declined';
      this.evaluateEarlyRematch();
    } else {
      this.callbacks.onStateChanged();
    }
    return true;
  }

  public setPlayerConnection(playerId: string, connected: boolean): void {
    if (this.disposed) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.hasLeftSpectator) return;
    player.connected = connected;

    if (!connected && this.matchPhase === 'podium') {
      if (player.rematchVote === 'accepted') {
        player.rematchVote = 'pending';
      }
      this.evaluateEarlyRematch();
      return;
    }

    this.callbacks.onStateChanged();
  }

  public syncHost(newHostPlayerId: string): void {
    for (const p of this.players) {
      p.isHost = p.id === newHostPlayerId;
    }
  }

  public setPlayerAvatar(playerId: string, avatarId: string): boolean {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;
    if (player.avatarId === avatarId) return false;
    player.avatarId = avatarId;
    return true;
  }

  public voteRematch(playerId: string, accept: boolean): boolean {
    if (this.disposed || this.matchPhase !== 'podium') return false;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.hasLeftSpectator || !player.connected) return false;

    player.rematchVote = accept ? 'accepted' : 'declined';
    this.evaluateEarlyRematch();
    return true;
  }

  public returnToLobby(): boolean {
    if (this.disposed) return false;
    this.clearAllTimers();
    this.matchPhase = 'lobby';
    this.introEndsAt = null;
    this.roundEndsAt = null;
    this.revealEndsAt = null;
    this.rematchEndsAt = null;
    this.lastReveal = null;
    this.lastResult = null;
    this.lostRounds = [];
    this.currentQuestion = null;
    this.currentOpaqueQuestionId = null;
    this.callbacks.onReturnToLobby();
    return true;
  }

  public serialize(roomPlayers?: OnlineRoomPlayer[]): VersusPublicState {
    const avatarOverrideById = new Map(
      (roomPlayers ?? []).map((p) => [p.id, p.avatarId])
    );

    const publicQuestion =
      this.currentQuestion &&
      this.currentOpaqueQuestionId &&
      (this.matchPhase === 'round_open' ||
        this.matchPhase === 'sudden_death' ||
        this.matchPhase === 'round_reveal')
        ? toPublicVersusQuestion(this.currentQuestion, this.currentOpaqueQuestionId)
        : null;

    const publicPlayers: VersusPlayerPublicState[] = this.players.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatarId: avatarOverrideById.get(p.id) ?? p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      participationState: p.participationState,
      currentFloor: p.currentFloor,
      hasAnsweredCurrentRound: p.hasSolvedCurrentRound,
      isValidatingCurrentRound: p.isValidatingCurrentRound,
      wrongAttemptsCurrentRound: p.wrongAttemptsCurrentRound,
      effectiveDeadlineAt:
        this.matchPhase === 'round_open' || this.matchPhase === 'sudden_death'
          ? this.getEffectiveDeadline(p)
          : null,
      answeredAtMs: p.answeredAtMs,
      eliminatedAtRound: p.eliminatedAtRound,
      placement: p.placement,
      score: p.score,
      correctAnswers: p.correctAnswers,
      wins: p.wins,
      rematchVote: p.rematchVote,
    }));

    return {
      matchPhase: this.matchPhase,
      roundId: this.roundId,
      isSuddenDeath: this.isSuddenDeath,
      suddenDeathRound: this.suddenDeathRound,
      currentFloor: this.currentFloor,
      introEndsAt: this.introEndsAt,
      roundEndsAt: this.roundEndsAt,
      revealEndsAt: this.revealEndsAt,
      rematchEndsAt: this.rematchEndsAt,
      currentQuestion: publicQuestion,
      globalUsedAnswers: [...this.publicUsedAnswers],
      reveal: this.lastReveal,
      players: publicPlayers,
      isTie: this.isTie,
      winnerPlayerIds: [...this.winnerPlayerIds],
      hasWinner: this.hasWinner,
    };
  }

  private getEffectiveDeadline(player: VersusEnginePlayer): number | null {
    if (this.roundEndsAt === null) return null;
    const comp = Math.min(this.maxLatencyCompensationMs, player.latencyCompensatedMs);
    return this.roundEndsAt + comp;
  }

  private getActivePlayers(): VersusEnginePlayer[] {
    return this.players.filter(
      (p) => p.participationState === 'active' && !p.hasLeftSpectator
    );
  }

  private openNextRound(): void {
    if (this.disposed) return;
    this.clearRoundAndPhaseTimers();

    // Eliminate any player who solved the previous round and then left before the next round opens
    const leftAfterSolve = this.players.filter(
      (p) => p.participationState === 'active' && p.hasLeftSpectator
    );
    if (leftAfterSolve.length > 0) {
      const remaining = this.getActivePlayers();
      const sharedPlace = remaining.length + 1;
      this.eliminationOrderCounter += 1;
      for (const lp of leftAfterSolve) {
        lp.participationState = 'eliminated';
        lp.eliminatedAtRound = this.roundId;
        lp.eliminatedAtOrder = this.eliminationOrderCounter;
        lp.placement = sharedPlace;
        lp.won = false;
        lp.outcomeStatus = 'disconnected';
      }
      if (remaining.length <= 1) {
        if (remaining.length === 1) {
          const winner = remaining[0];
          winner.placement = 1;
          winner.won = true;
          winner.wins += 1;
          this.winnerPlayerIds = [winner.id];
          this.hasWinner = true;
          this.isTie = false;
        } else {
          this.winnerPlayerIds = [];
          this.hasWinner = false;
          this.isTie = true;
        }
        this.enterPodium('disconnect');
        return;
      }
    }

    const activePlayers = this.getActivePlayers();
    if (activePlayers.length <= 1) {
      if (activePlayers.length === 1 && !this.hasWinner) {
        const winner = activePlayers[0];
        winner.placement = 1;
        winner.won = true;
        winner.wins += 1;
        this.winnerPlayerIds = [winner.id];
        this.hasWinner = true;
        this.isTie = false;
      }
      this.enterPodium('elimination');
      return;
    }

    for (const p of this.players) {
      if (p.participationState === 'eliminated') {
        p.participationState = 'spectator';
      }
      p.hasSolvedCurrentRound = false;
      p.isValidatingCurrentRound = false;
      p.submissionSeq = 0;
      p.latencyCompensatedMs = 0;
      p.wrongAttemptsCurrentRound = 0;
      p.solvedRecord = null;
      p.answeredAtMs = null;
    }

    this.roundId += 1;
    if (this.isSuddenDeath) {
      this.suddenDeathRound += 1;
    }

    this.introEndsAt = null;
    this.revealEndsAt = null;
    this.lastReveal = null;

    const { question, opaqueQuestionId } = this.questionQueue.getQuestionForRound({
      floor: this.currentFloor,
      isSuddenDeath: this.isSuddenDeath,
      globalUsedAnswers: this.globalUsedAnswers,
      askedPromptsInMatch: this.askedPromptsInMatch,
    });

    this.currentQuestion = question;
    this.currentOpaqueQuestionId = opaqueQuestionId;
    this.askedPromptsInMatch.push(question.prompt);

    this.matchPhase = this.isSuddenDeath ? 'sudden_death' : 'round_open';
    const now = Date.now();
    this.roundStartedAtMs = now;
    this.roundEndsAt = now + this.roundDurationMs;
    this.callbacks.onStateChanged();

    this.roundTimer = setTimeout(() => {
      this.roundTimer = null;
      if (
        this.disposed ||
        (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death')
      ) {
        return;
      }
      this.handleRoundDeadlineReached();
    }, this.roundDurationMs);
  }

  private handleRoundDeadlineReached(): void {
    if (this.disposed) return;
    if (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death') return;

    const now = Date.now();
    const activeUnsolved = this.getActivePlayers().filter(
      (p) => !p.hasSolvedCurrentRound
    );

    if (activeUnsolved.length === 0) {
      this.closeRoundAndReveal();
      return;
    }

    // Check if any unsolved active player still has in-flight validation OR compensated retry time
    const hardCap = (this.roundEndsAt ?? now) + this.maxLatencyCompensationMs;
    if (now >= hardCap) {
      this.closeRoundAndReveal();
      return;
    }

    let maxWaitUntil = now;
    for (const p of activeUnsolved) {
      const effective = Math.min(hardCap, this.getEffectiveDeadline(p) ?? now);
      if (effective > maxWaitUntil) {
        maxWaitUntil = effective;
      }
      if (p.isValidatingCurrentRound) {
        const inFlightCap = Math.min(hardCap, now + this.maxLatencyCompensationMs);
        if (inFlightCap > maxWaitUntil) {
          maxWaitUntil = inFlightCap;
        }
      }
    }

    if (maxWaitUntil > now) {
      if (this.graceTimer) {
        clearTimeout(this.graceTimer);
      }
      this.graceTimer = setTimeout(() => {
        this.graceTimer = null;
        if (
          this.disposed ||
          (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death')
        ) {
          return;
        }
        this.handleRoundDeadlineReached();
      }, maxWaitUntil - now);
      this.callbacks.onStateChanged();
      return;
    }

    this.closeRoundAndReveal();
  }

  private closeRoundAndReveal(): void {
    if (this.disposed) return;
    if (this.matchPhase !== 'round_open' && this.matchPhase !== 'sudden_death') return;

    this.clearRoundAndPhaseTimers();
    this.roundEndsAt = null;

    // Include players who solved this round even if they disconnected after solving
    const roundParticipants = this.players.filter(
      (p) =>
        p.participationState === 'active' &&
        (!p.hasLeftSpectator || p.hasSolvedCurrentRound)
    );
    const previouslyEliminated = this.players
      .filter((p) => p.participationState !== 'active' && p.placement !== null)
      .map((p) => ({ id: p.id, placement: p.placement! }));

    const rankingInputs: Array<{ id: string; isCorrect: boolean }> = [];
    const groupMap = new Map<string, VersusSealedGroup>();
    const noAnswerPlayerIds: string[] = [];
    const wrongAttemptsByPlayerId: Record<string, number> = {};

    const newlySealedMap = new Map<string, { record: UsedAnswerRecord; playerIds: string[] }>();

    for (const player of roundParticipants) {
      player.isValidatingCurrentRound = false;
      player.submissionSeq += 1;
      wrongAttemptsByPlayerId[player.id] = player.wrongAttemptsCurrentRound;

      if (player.hasSolvedCurrentRound && player.solvedRecord) {
        rankingInputs.push({ id: player.id, isCorrect: true });
        this.emitPlayerQuestionSafe(player, 'solved', player.solvedRecord.canonicalId);

        const cid = player.solvedRecord.canonicalId;
        const existingGroup = groupMap.get(cid);
        if (existingGroup) {
          existingGroup.playerIds.push(player.id);
          existingGroup.count += 1;
        } else {
          groupMap.set(cid, {
            canonicalId: cid,
            canonicalName: player.solvedRecord.canonicalName,
            playerIds: [player.id],
            count: 1,
          });
        }

        const sealedEntry = newlySealedMap.get(cid);
        if (sealedEntry) {
          sealedEntry.playerIds.push(player.id);
        } else {
          newlySealedMap.set(cid, {
            record: player.solvedRecord,
            playerIds: [player.id],
          });
        }
      } else {
        rankingInputs.push({ id: player.id, isCorrect: false });
        this.emitPlayerQuestionSafe(
          player,
          player.wrongAttemptsCurrentRound > 0 ? 'failed' : 'no_response',
          null
        );
        if (player.wrongAttemptsCurrentRound === 0 && this.currentQuestion) {
          this.emitQuestionAnalyticsSafe({
            eventId: `vs:${this.matchKey ?? 'room'}:m${this.matchSeq}:r${this.roundId}:p${player.id}:noresp`,
            question: this.currentQuestion,
            floor: this.currentQuestion.level,
            trustLevel: 'server_verified',
            outcome: 'no_response',
            canonicalId: null,
            responseTimeMs: null,
          });
        }
        noAnswerPlayerIds.push(player.id);
      }
    }

    // Atomically seal all accepted answers from this round into the global match history
    const existingGlobalIds = new Set(this.globalUsedAnswers.map((u) => u.canonicalId));
    for (const [cid, entry] of newlySealedMap.entries()) {
      if (!existingGlobalIds.has(cid)) {
        existingGlobalIds.add(cid);
        this.globalUsedAnswers.push(entry.record);
        this.publicUsedAnswers.push({
          level: entry.record.level,
          canonicalName: entry.record.canonicalName,
          playerSlot:
            this.players.find((p) => p.id === entry.playerIds[0])?.slot ?? 0,
          playerName: entry.playerIds
            .map((pid) => this.players.find((p) => p.id === pid)?.name ?? '')
            .filter(Boolean)
            .join(', '),
        });
      }
    }

    const rawEvaluation = evaluateRoundEliminations({
      activePlayers: rankingInputs,
      previouslyEliminated,
      isSuddenDeath: this.isSuddenDeath,
    });

    // T3.5: Sudden Death is capped at maxSuddenDeathRounds (default 3; null = unlimited for tournaments).
    const reachedSuddenDeathCap =
      this.isSuddenDeath &&
      this.maxSuddenDeathRounds !== null &&
      this.suddenDeathRound >= this.maxSuddenDeathRounds &&
      !rawEvaluation.matchFinished;

    const evaluation = reachedSuddenDeathCap
      ? {
          ...rawEvaluation,
          continueSuddenDeath: false,
          matchFinished: true,
          hasWinner: false,
          isTie: true,
          winnerPlayerIds: [] as string[],
          placementsByPlayerId: {
            ...rawEvaluation.placementsByPlayerId,
            ...Object.fromEntries(rankingInputs.map((p) => [p.id, 1])),
          },
          wonByPlayerId: {
            ...rawEvaluation.wonByPlayerId,
            ...Object.fromEntries(rankingInputs.map((p) => [p.id, false])),
          },
        }
      : rawEvaluation;

    const roundFloor = this.currentFloor;
    const wasSuddenDeath = this.isSuddenDeath;

    const advancedPlayerIds: string[] = [];
    const eliminatedPlayerIds: string[] = [];

    // Advance survivors together when round closes (only if round produced survivors)
    const someoneSolved = evaluation.survivorIds.some((id) =>
      rankingInputs.find((r) => r.id === id)?.isCorrect
    );
    if (someoneSolved && !evaluation.matchFinished) {
      this.currentFloor += 1;
    }

    for (const survivorId of evaluation.survivorIds) {
      const player = this.players.find((p) => p.id === survivorId);
      if (!player) continue;
      if (player.hasSolvedCurrentRound) {
        player.currentFloor += 1;
        advancedPlayerIds.push(player.id);
      } else {
        player.currentStreak = 0;
      }
    }

    if (evaluation.newlyEliminatedIds.length > 0) {
      this.eliminationOrderCounter += 1;
      for (const elimId of evaluation.newlyEliminatedIds) {
        const player = this.players.find((p) => p.id === elimId);
        if (!player) continue;
        player.participationState = 'eliminated';
        player.eliminatedAtRound = this.roundId;
        player.eliminatedAtOrder = this.eliminationOrderCounter;
        player.currentStreak = 0;
        player.placement = evaluation.placementsByPlayerId[elimId] ?? null;
        player.won = false;
        player.outcomeStatus = 'eliminated';
        eliminatedPlayerIds.push(elimId);
      }
    }

    if (evaluation.activateSuddenDeath) {
      this.isSuddenDeath = true;
    }

    // Revalidate any queued future questions against updated globalUsedAnswers, then pre-fetch 8+ or Sudden Death
    if (!evaluation.matchFinished) {
      this.questionQueue.revalidateAfterReveal(
        this.currentFloor,
        this.globalUsedAnswers,
        this.isSuddenDeath
      );
      this.questionQueue.prefetchUpcoming(
        this.currentFloor,
        this.globalUsedAnswers,
        this.isSuddenDeath
      );
    }

    const validReferenceAnswers = this.currentQuestion
      ? getReferenceAnswersForReveal(this.currentQuestion, this.globalUsedAnswers)
      : [];

    if (
      this.currentQuestion &&
      (eliminatedPlayerIds.length > 0 ||
        (evaluation.matchFinished && evaluation.isTie))
    ) {
      const roundParticipants = this.players.filter((p) =>
        rankingInputs.some((r) => r.id === p.id)
      );
      const playerAnswers: VersusLostRoundPlayerAnswer[] = roundParticipants
        .slice()
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({
          playerId: p.id,
          playerName: p.name,
          slot: p.slot,
          canonicalName: p.solvedRecord?.canonicalName ?? null,
          eliminatedThisRound: eliminatedPlayerIds.includes(p.id),
        }));

      this.lostRounds.push({
        roundId: this.roundId,
        floor: roundFloor,
        isSuddenDeath: wasSuddenDeath,
        prompt: this.currentQuestion.prompt,
        mostObviousAnswer: this.currentQuestion.mostObviousAnswer || null,
        validReferenceAnswers,
        eliminatedPlayerIds: [...eliminatedPlayerIds],
        playerAnswers,
      });
    }

    const sealedGroups = Array.from(groupMap.values());
    const playerAnswerCount = sealedGroups.reduce(
      (sum, g) => sum + g.playerIds.length,
      0
    );
    const isSuddenDeathInstantWin =
      this.isSuddenDeath &&
      evaluation.matchFinished &&
      advancedPlayerIds.length > 0;
    const effectiveRevealDurationMs =
      this.revealDurationOverrideMs !== null
        ? this.revealDurationOverrideMs
        : isSuddenDeathInstantWin
          ? VERSUS_REVEAL_SCHEDULE.climbWindowMs
          : computeVersusRevealDurationMs({
              playerAnswerCount,
              noAnswerCount: noAnswerPlayerIds.length,
              canonicalGroupCount: sealedGroups.length,
            });

    const revealStartedAt = Date.now();
    this.matchPhase = 'round_reveal';
    this.pendingMatchFinished = evaluation.matchFinished;
    this.revealEndsAt = revealStartedAt + effectiveRevealDurationMs;
    this.lastReveal = {
      roundId: this.roundId,
      sealedGroups,
      noAnswerPlayerIds,
      wrongAttemptsByPlayerId,
      validReferenceAnswers,
      eliminatedPlayerIds,
      advancedPlayerIds,
      revealStartedAt,
      revealEndsAt: this.revealEndsAt,
    };

    const finalizeAfterReveal = () => {
      if (this.disposed || this.matchPhase !== 'round_reveal') return;
      if (evaluation.matchFinished) {
        for (const p of this.players) {
          if (evaluation.placementsByPlayerId[p.id] !== undefined) {
            p.placement = evaluation.placementsByPlayerId[p.id];
          }
          p.won = Boolean(evaluation.wonByPlayerId[p.id]);
          if (p.won) {
            p.wins += 1;
          }
        }
        this.isTie = evaluation.isTie;
        this.winnerPlayerIds = [...evaluation.winnerPlayerIds];
        this.hasWinner = evaluation.hasWinner;
        this.enterPodium(evaluation.isTie ? 'tie' : 'elimination');
      } else {
        this.openNextRound();
      }
    };

    if (effectiveRevealDurationMs === 0) {
      this.callbacks.onStateChanged();
      finalizeAfterReveal();
      return;
    }

    this.callbacks.onStateChanged();
    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      finalizeAfterReveal();
    }, effectiveRevealDurationMs);
  }

  private eliminatePlayerByAbandon(
    player: VersusEnginePlayer,
    reason: 'forfeit' | 'disconnect'
  ): void {
    const activeInRound = this.players.filter(
      (p) =>
        p.participationState === 'active' &&
        (!p.hasLeftSpectator || p.hasSolvedCurrentRound)
    );
    const survivorsCount = Math.max(
      0,
      activeInRound.filter((p) => p.id !== player.id).length
    );

    this.eliminationOrderCounter += 1;
    player.participationState = 'eliminated';
    player.isValidatingCurrentRound = false;
    player.submissionSeq += 1;
    player.eliminatedAtRound = Math.max(1, this.roundId);
    player.eliminatedAtOrder = this.eliminationOrderCounter;
    player.currentStreak = 0;
    player.placement = survivorsCount + 1;
    player.won = false;
    player.outcomeStatus = reason === 'forfeit' ? 'forfeited' : 'disconnected';
    if (reason === 'disconnect') {
      player.hasLeftSpectator = true;
    }

    const remainingSurvivors = activeInRound.filter((p) => p.id !== player.id);

    if (remainingSurvivors.length <= 1) {
      this.clearRoundAndPhaseTimers();
      if (remainingSurvivors.length === 1) {
        const winner = remainingSurvivors[0];
        winner.placement = 1;
        winner.won = true;
        winner.wins += 1;
        this.winnerPlayerIds = [winner.id];
        this.hasWinner = true;
        this.isTie = false;
      } else {
        this.winnerPlayerIds = [];
        this.hasWinner = false;
        this.isTie = true;
      }
      this.enterPodium(reason);
      return;
    }

    if (
      (this.matchPhase === 'round_open' || this.matchPhase === 'sudden_death') &&
      remainingSurvivors.every((p) => p.hasSolvedCurrentRound)
    ) {
      this.closeRoundAndReveal();
      return;
    }

    this.callbacks.onStateChanged();
  }

  private enterPodium(
    finishReason: 'elimination' | 'tie' | 'forfeit' | 'disconnect'
  ): void {
    if (this.disposed) return;
    this.clearRoundAndPhaseTimers();

    this.matchPhase = 'podium';
    this.introEndsAt = null;
    this.roundEndsAt = null;
    this.revealEndsAt = null;

    for (const p of this.players) {
      if (!p.hasLeftSpectator) {
        p.participationState = 'finished';
      }
      p.rematchVote = p.hasLeftSpectator ? 'declined' : 'pending';
    }

    const ordered = [...this.players].sort((a, b) => {
      const placeA = a.placement ?? Number.MAX_SAFE_INTEGER;
      const placeB = b.placement ?? Number.MAX_SAFE_INTEGER;
      if (placeA !== placeB) return placeA - placeB;
      if (b.score !== a.score) return b.score - a.score;
      return a.slot - b.slot;
    });

    const primaryWinner =
      this.winnerPlayerIds.length === 1
        ? ordered.find((p) => p.id === this.winnerPlayerIds[0]) ?? ordered[0]
        : ordered[0];

    const decisiveFloor = ordered.reduce(
      (max, p) => Math.max(max, p.currentFloor),
      1
    );

    const podiumPublic: OnlineRoomPlayer[] = ordered.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      lives: p.won ? 1 : 0,
      maxLives: 1,
      eliminated: !p.won,
      eliminatedAtOrder: p.eliminatedAtOrder,
      floorsCleared: Math.max(0, p.currentFloor - 1),
      score: p.score,
      fastestSeconds: p.fastestSeconds,
      towersSurvived: 0,
      wins: p.wins,
    }));

    const decisiveValidAnswers = this.currentQuestion
      ? getReferenceAnswersForReveal(this.currentQuestion, this.globalUsedAnswers)
      : [];

    this.lastResult = {
      winnerPlayerId: this.hasWinner && primaryWinner ? primaryWinner.id : '',
      winnerPlayerIds: [...this.winnerPlayerIds],
      isTie: this.isTie,
      winnerName:
        this.hasWinner && primaryWinner ? primaryWinner.name : 'Empate múltiple',
      winnerSlot: primaryWinner?.slot ?? 0,
      finishReason,
      decisiveFloor,
      decisivePrompt: this.currentQuestion?.prompt ?? '',
      decisiveTopicId: this.topicId,
      decisiveTopicName: this.topicName,
      decisiveValidAnswers,
      versusLostRounds: [...this.lostRounds],
      podium: podiumPublic,
      totalFloorsCleared: ordered.reduce(
        (sum, p) => sum + Math.max(0, p.currentFloor - 1),
        0
      ),
      totalTowersPlayed: 1,
      towerHistory: [],
    };

    this.startRematchTimer();
    this.callbacks.onMatchFinished({
      orderedPlayers: ordered,
      winnerId: this.hasWinner && primaryWinner ? primaryWinner.id : null,
      winnerIds: [...this.winnerPlayerIds],
      isTie: this.isTie,
      finishReason,
      decisiveFloor,
      decisivePrompt: this.currentQuestion?.prompt ?? '',
      roundNumber: this.roundId,
    });
    this.callbacks.onStateChanged();
  }

  private startRematchTimer(): void {
    if (this.rematchTimer) {
      clearTimeout(this.rematchTimer);
      this.rematchTimer = null;
    }
    if (this.rematchDurationMs === null) {
      this.rematchEndsAt = null;
      return;
    }
    this.rematchEndsAt = Date.now() + this.rematchDurationMs;
    this.rematchTimer = setTimeout(() => {
      this.rematchTimer = null;
      if (this.disposed || this.matchPhase !== 'podium') return;
      this.resolveRematchAtDeadline();
    }, this.rematchDurationMs);
  }

  private evaluateEarlyRematch(): void {
    if (this.matchPhase !== 'podium') return;
    if (this.players.every((p) => p.hasLeftSpectator)) {
      this.clearAllTimers();
      this.matchPhase = 'closed';
      this.callbacks.onRoomClosed('Todos los jugadores salieron de la sala.');
      return;
    }

    const connectedNonLeft = this.players.filter(
      (p) => p.connected && !p.hasLeftSpectator
    );
    if (connectedNonLeft.length === 0) {
      // Transient disconnect in podium: keep the room alive until rematchTimer expires
      // so disconnected players can still rejoin seamlessly.
      this.callbacks.onStateChanged();
      return;
    }

    const accepted = connectedNonLeft.filter((p) => p.rematchVote === 'accepted');
    if (
      accepted.length >= 2 &&
      connectedNonLeft.every((p) => p.rematchVote === 'accepted')
    ) {
      this.executePartialRematch(accepted);
      return;
    }

    this.callbacks.onStateChanged();
  }

  private resolveRematchAtDeadline(): void {
    const connectedAccepted = this.players.filter(
      (p) => p.connected && !p.hasLeftSpectator && p.rematchVote === 'accepted'
    );

    if (connectedAccepted.length >= 2) {
      this.executePartialRematch(connectedAccepted);
      return;
    }

    const connected = this.players.filter(
      (p) => p.connected && !p.hasLeftSpectator
    );
    if (connected.length === 0) {
      this.clearAllTimers();
      this.matchPhase = 'closed';
      this.callbacks.onRoomClosed('Todos los jugadores abandonaron la revancha.');
      return;
    }

    const currentHost = connected.find((p) => p.isHost);
    if (!currentHost) {
      const nextHost = connected[0];
      nextHost.isHost = true;
      this.callbacks.onHostChanged(nextHost.id);
    }

    this.returnToLobby();
  }

  private executePartialRematch(acceptedPlayers: VersusEnginePlayer[]): void {
    if (this.rematchTimer) {
      clearTimeout(this.rematchTimer);
      this.rematchTimer = null;
    }
    this.rematchEndsAt = null;

    const acceptedSet = new Set(acceptedPlayers.map((p) => p.id));
    const toKick = this.players
      .filter((p) => !acceptedSet.has(p.id) && !p.hasLeftSpectator)
      .map((p) => p.id);

    if (toKick.length > 0) {
      this.callbacks.onKickNonRematchPlayers(
        toKick,
        'La revancha comenzó sin tu confirmación.'
      );
    }

    if (!acceptedPlayers.some((p) => p.isHost)) {
      acceptedPlayers[0].isHost = true;
      this.callbacks.onHostChanged(acceptedPlayers[0].id);
    }

    const reindexed = acceptedPlayers.map((p, idx) => ({
      id: p.id,
      slot: idx as SurvivalSeatSlot,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      accountPlayerId: p.accountPlayerId,
      wins: p.wins,
    }));

    this.startMatch(reindexed, this.topicId, this.topicName);
  }

  private clearRoundAndPhaseTimers(): void {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    if (this.roundTimer) {
      clearTimeout(this.roundTimer);
      this.roundTimer = null;
    }
    if (this.graceTimer) {
      clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  }

  private emitPlayerQuestionSafe(
    player: VersusEnginePlayer,
    resolution: 'solved' | 'failed' | 'no_response',
    canonicalId: string | null
  ): void {
    if (!this.onPlayerQuestion || !this.currentQuestion) return;
    try {
      const attempts =
        resolution === 'solved'
          ? player.wrongAttemptsCurrentRound + 1
          : player.wrongAttemptsCurrentRound;
      this.onPlayerQuestion({
        eventId: `vs:${this.matchKey ?? 'room'}:m${this.matchSeq}:r${this.roundId}:p${player.id}`,
        question: this.currentQuestion,
        floor: this.currentQuestion.level,
        trustLevel: 'server_verified',
        resolution,
        attempts,
        solveTimeMs:
          resolution === 'solved' &&
          this.roundStartedAtMs !== null &&
          player.answeredAtMs !== null
            ? Math.max(0, player.answeredAtMs - this.roundStartedAtMs)
            : null,
        canonicalId,
      });
    } catch {
      // Analytics must never interrupt match progression
    }
  }

  private emitQuestionAnalyticsSafe(event: RecordQuestionOutcomeInput): void {
    if (!this.onQuestionAnalytics) return;
    try {
      this.onQuestionAnalytics(event);
    } catch {
      // Analytics must never interrupt match progression
    }
  }

  private clearAllTimers(): void {
    this.clearRoundAndPhaseTimers();
    if (this.rematchTimer) {
      clearTimeout(this.rematchTimer);
      this.rematchTimer = null;
    }
  }
}
