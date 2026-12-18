import {
  findUsedCollision,
  resolveEquivalentCanonicalId,
  validateAnswerLocally,
} from '../game/matcher.ts';
import type {
  OnlineRoomPlayer,
  OnlineRoomResult,
  ServerRoomMessage,
  TowerRushMatchPhase,
  TowerRushPlayerPublicState,
  TowerRushPlayerStatus,
  TowerRushPublicState,
  TowerRushQuestionRecap,
  TowerRushTowerFloors,
} from '../game/roomTypes.ts';
import { getDifficultyForLevel } from '../game/scoring.ts';
import type {
  SurvivalSeatSlot,
  UsedAnswerRecord,
  ValidationResult,
} from '../game/types.ts';
import { resolveCuratedEntityForTopic } from './answerLearningService.ts';
import { validateAnswerWithAI } from './geminiService.ts';
import {
  type TowerRushPreparedQuestion,
  toPublicTowerRushQuestion,
} from './towerRushQuestionProvider.ts';

export const DEFAULT_TOWER_RUSH_INTRO_MS = 7_220;
export const DEFAULT_TOWER_RUSH_FLOOR_DURATION_MS = 30_000;
export const MAX_TOWER_RUSH_LATENCY_COMPENSATION_MS = 10_000;

export interface TowerRushEnginePlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId: string;
  isHost: boolean;
  connected: boolean;
  accountPlayerId: string | null;
  status: TowerRushPlayerStatus;
  currentFloor: number;
  highestFloorReached: number;
  floorsCompletedByAnswer: number;
  correctAnswers: number;
  wrongAttempts: number;
  wrongAttemptsCurrentFloor: number;
  usedAnswers: UsedAnswerRecord[];
  usedCanonicalIds: Set<string>;
  floorStartedAtMs: number | null;
  floorEndsAtMs: number | null;
  latencyCompensatedMs: number;
  totalCorrectTimeMs: number;
  isValidatingCurrentFloor: boolean;
  submissionSeq: number;
  pendingValidationFloor: number | null;
  pendingReceivedAtMs: number | null;
  pendingReceiptSeq: number | null;
  floorTimer: ReturnType<typeof setTimeout> | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  placement: number | null;
  wins: number;
  rematchVote: 'pending' | 'accepted' | 'declined';
}

export interface TowerRushMatchInitPlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId?: string;
  isHost: boolean;
  connected: boolean;
  accountPlayerId?: string | null;
  wins?: number;
}

export interface TowerRushEngineCallbacks {
  onStateChanged: () => void;
  onPrivatePlayerMessage: (playerId: string, message: ServerRoomMessage) => void;
  onMatchFinished: (params: {
    orderedPlayers: TowerRushEnginePlayer[];
    winnerId: string | null;
    hasWinner: boolean;
    finishReason: 'race_win' | 'all_locked';
  }) => void;
  onRequestRematch: (acceptedPlayers: TowerRushMatchInitPlayer[]) => void;
  onKickNonRematchPlayers: (playerIds: string[], reason: string) => void;
  onHostChanged: (newHostPlayerId: string) => void;
  onReturnToLobby: () => void;
  onRoomClosed: (reason: string) => void;
}

export interface TowerRushMatchEngineOptions {
  topicId: string;
  topicName: string;
  totalFloors: TowerRushTowerFloors;
  questions: readonly TowerRushPreparedQuestion[];
  introDurationMs?: number;
  floorDurationMs?: number;
  maxLatencyCompensationMs?: number;
  getDynamicAliasesForTopic?: (
    topicId: string
  ) => ReadonlyMap<string, readonly string[]> | undefined;
  validateAnswer?: typeof validateAnswerWithAI;
  callbacks: TowerRushEngineCallbacks;
}

interface PendingWinnerCandidate {
  playerId: string;
  receivedAtMs: number;
  receiptSeq: number;
  canonicalId: string;
  canonicalName: string;
  usedRecord: UsedAnswerRecord;
  answerElapsedMs: number;
}

function isReceiptEarlier(
  aMs: number,
  aSeq: number,
  bMs: number,
  bSeq: number
): boolean {
  if (aMs !== bMs) return aMs < bMs;
  return aSeq < bSeq;
}

function finalizeClosedEntity(params: {
  rawCanonicalId: string;
  rawInputText: string;
  preparedQuestion: TowerRushPreparedQuestion;
  usedCopy: UsedAnswerRecord[];
  dynamicAliasesByCanonicalId?: ReadonlyMap<string, readonly string[]>;
  source: 'local' | 'gemini';
}): ValidationResult {
  const {
    rawCanonicalId,
    rawInputText,
    preparedQuestion,
    usedCopy,
    dynamicAliasesByCanonicalId,
    source,
  } = params;

  const normalizedId = resolveEquivalentCanonicalId(rawCanonicalId);
  const entity = preparedQuestion.allowedEntitiesById.get(normalizedId);
  if (!normalizedId || !entity || !preparedQuestion.allowedCanonicalIds.has(normalizedId)) {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0.9,
      reason: 'Esa respuesta no corresponde a las entidades válidas de este piso.',
      alreadyUsed: false,
      source,
    };
  }

  const extraDynamic = dynamicAliasesByCanonicalId?.get(normalizedId) ?? [];
  const combinedAliases = [...entity.aliases, ...extraDynamic];

  const collision = findUsedCollision(
    rawInputText,
    usedCopy,
    normalizedId,
    entity.canonicalName,
    combinedAliases,
    dynamicAliasesByCanonicalId
  );
  if (collision) {
    return {
      isValid: false,
      canonicalAnswer: collision.canonicalName,
      canonicalId: collision.canonicalId,
      confidence: 1,
      reason: `Ya utilizaste "${collision.canonicalName}" en el nivel ${collision.level}. Prueba con otra respuesta.`,
      alreadyUsed: true,
      source,
    };
  }

  return {
    isValid: true,
    canonicalAnswer: entity.canonicalName,
    canonicalId: normalizedId,
    confidence: 0.99,
    reason: `Respuesta correcta: ${entity.canonicalName}.`,
    alreadyUsed: false,
    source,
  };
}

/**
 * Synchronous closed-universe local validator for Tower Rush.
 * Returns null if local matching is inconclusive and Gemini is needed.
 */
export function validateTowerRushAnswerLocally(params: {
  rawInput: string;
  preparedQuestion: TowerRushPreparedQuestion;
  playerUsedAnswers: readonly UsedAnswerRecord[];
  dynamicAliasesByCanonicalId?: ReadonlyMap<string, readonly string[]>;
}): ValidationResult | null {
  const usedCopy = [...params.playerUsedAnswers];
  const localVerdict = validateAnswerLocally(
    params.rawInput,
    params.preparedQuestion.question,
    usedCopy,
    { dynamicAliasesByCanonicalId: params.dynamicAliasesByCanonicalId }
  );
  if (!localVerdict) return null;
  if (localVerdict.alreadyUsed || !localVerdict.isValid) {
    return localVerdict;
  }
  return finalizeClosedEntity({
    rawCanonicalId: localVerdict.canonicalId,
    rawInputText: params.rawInput,
    preparedQuestion: params.preparedQuestion,
    usedCopy,
    dynamicAliasesByCanonicalId: params.dynamicAliasesByCanonicalId,
    source: 'local',
  });
}

/**
 * Specific closed-universe validation adapter for Tower Rush.
 * Never alters Versus or Survival validation behavior.
 */
export async function validateTowerRushAnswer(params: {
  rawInput: string;
  preparedQuestion: TowerRushPreparedQuestion;
  playerUsedAnswers: readonly UsedAnswerRecord[];
  dynamicAliasesByCanonicalId?: ReadonlyMap<string, readonly string[]>;
  validateAnswerFn: typeof validateAnswerWithAI;
  accountPlayerId?: string | null;
  skipLocal?: boolean;
}): Promise<ValidationResult> {
  const {
    rawInput,
    preparedQuestion,
    playerUsedAnswers,
    dynamicAliasesByCanonicalId,
    validateAnswerFn,
    skipLocal = false,
  } = params;

  const usedCopy = [...playerUsedAnswers];
  const question = preparedQuestion.question;

  if (!skipLocal) {
    const syncVerdict = validateTowerRushAnswerLocally({
      rawInput,
      preparedQuestion,
      playerUsedAnswers: usedCopy,
      dynamicAliasesByCanonicalId,
    });
    if (syncVerdict) {
      return syncVerdict;
    }
  }

  // 2. Async Gemini validation (only when local didn't resolve)
  let aiVerdict: ValidationResult;
  try {
    aiVerdict = await validateAnswerFn({
      userAnswer: rawInput,
      question,
      usedAnswers: usedCopy,
      confidenceThreshold: 0.72,
      dynamicAliasesByCanonicalId,
      learningContext: {
        accountPlayerId: params.accountPlayerId ?? null,
        verifiedMatchKey: null,
      },
    });
  } catch {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0,
      reason: 'Error temporal de conexión con el validador IA. Intenta de nuevo.',
      alreadyUsed: false,
      source: 'local',
      connectionError: true,
    };
  }

  if (aiVerdict.connectionError || aiVerdict.alreadyUsed || !aiVerdict.isValid) {
    return aiVerdict;
  }

  const candidateName =
    typeof aiVerdict.canonicalAnswer === 'string'
      ? aiVerdict.canonicalAnswer.trim()
      : '';
  if (!candidateName) {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0,
      reason: 'No se pudo verificar la identidad canónica de tu respuesta.',
      alreadyUsed: false,
      source: 'gemini',
    };
  }

  // Strict closed-universe resolution: reject uncatalogued & ambiguous answers
  const resolution = resolveCuratedEntityForTopic(
    question.topicId,
    question,
    candidateName
  );
  if (resolution.status !== 'resolved') {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0.5,
      reason:
        resolution.status === 'ambiguous'
          ? 'Tu respuesta es ambigua. Escribe un nombre más específico.'
          : 'Esa respuesta no pertenece a las entidades verificables de este piso.',
      alreadyUsed: false,
      source: 'gemini',
    };
  }

  return finalizeClosedEntity({
    rawCanonicalId: resolution.canonicalId,
    rawInputText: rawInput,
    preparedQuestion,
    usedCopy,
    dynamicAliasesByCanonicalId,
    source: 'gemini',
  });
}

export class TowerRushMatchEngine {
  private readonly topicId: string;
  private readonly topicName: string;
  private readonly totalFloors: TowerRushTowerFloors;
  private readonly questions: readonly TowerRushPreparedQuestion[];
  private readonly introDurationMs: number;
  private readonly floorDurationMs: number;
  private readonly maxLatencyCompensationMs: number;
  private readonly getDynamicAliasesForTopic?: (
    topicId: string
  ) => ReadonlyMap<string, readonly string[]> | undefined;
  private readonly validateAnswerFn: typeof validateAnswerWithAI;
  private readonly callbacks: TowerRushEngineCallbacks;

  private players: TowerRushEnginePlayer[] = [];
  private matchPhase: TowerRushMatchPhase = 'intro';
  private matchSeq = 0;
  private globalReceiptSeq = 0;
  private introEndsAt: number | null = null;
  private rematchEndsAt: number | null = null;
  private raceStartedAtMs: number | null = null;
  private winnerElapsedMs: number | null = null;
  private matchFinished = false;
  private hasWinner = false;
  private winnerPlayerId: string | null = null;
  private pendingWinner: PendingWinnerCandidate | null = null;
  private lastResult: OnlineRoomResult | null = null;
  private disposed = false;

  private introTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TowerRushMatchEngineOptions) {
    if (options.questions.length !== options.totalFloors) {
      throw new Error(
        `TowerRushMatchEngine requires exactly ${options.totalFloors} prepared questions.`
      );
    }
    this.topicId = options.topicId;
    this.topicName = options.topicName;
    this.totalFloors = options.totalFloors;
    this.questions = options.questions;
    this.introDurationMs = Math.max(
      0,
      options.introDurationMs ?? DEFAULT_TOWER_RUSH_INTRO_MS
    );
    this.floorDurationMs = Math.max(
      100,
      options.floorDurationMs ?? DEFAULT_TOWER_RUSH_FLOOR_DURATION_MS
    );
    this.maxLatencyCompensationMs = Math.max(
      0,
      options.maxLatencyCompensationMs ?? MAX_TOWER_RUSH_LATENCY_COMPENSATION_MS
    );
    this.getDynamicAliasesForTopic = options.getDynamicAliasesForTopic;
    this.validateAnswerFn = options.validateAnswer ?? validateAnswerWithAI;
    this.callbacks = options.callbacks;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAllTimers();
  }

  public getPhase(): TowerRushMatchPhase {
    return this.matchPhase;
  }

  public getPlayers(): readonly TowerRushEnginePlayer[] {
    return this.players;
  }

  public getResult(): OnlineRoomResult | null {
    return this.lastResult;
  }

  public getRecentPrompts(): string[] {
    return this.questions.map((q) => q.question.prompt);
  }

  public getEffectiveDeadline(player: TowerRushEnginePlayer): number | null {
    if (player.floorEndsAtMs === null) return null;
    return player.floorEndsAtMs + player.latencyCompensatedMs;
  }

  public startMatch(initPlayers: readonly TowerRushMatchInitPlayer[]): void {
    if (this.disposed) return;
    this.clearAllTimers();
    this.matchSeq += 1;
    this.globalReceiptSeq = 0;
    this.matchFinished = false;
    this.hasWinner = false;
    this.winnerPlayerId = null;
    this.pendingWinner = null;
    this.lastResult = null;
    this.rematchEndsAt = null;
    this.raceStartedAtMs = null;
    this.winnerElapsedMs = null;

    this.players = [...initPlayers]
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({
        id: p.id,
        slot: p.slot,
        name: p.name,
        avatarId: p.avatarId ?? 'goku_saiyan',
        isHost: p.isHost,
        connected: p.connected,
        accountPlayerId: p.accountPlayerId ?? null,
        status: 'racing',
        currentFloor: 1,
        highestFloorReached: 1,
        floorsCompletedByAnswer: 0,
        correctAnswers: 0,
        wrongAttempts: 0,
        wrongAttemptsCurrentFloor: 0,
        usedAnswers: [],
        usedCanonicalIds: new Set<string>(),
        floorStartedAtMs: null,
        floorEndsAtMs: null,
        latencyCompensatedMs: 0,
        totalCorrectTimeMs: 0,
        isValidatingCurrentFloor: false,
        submissionSeq: 0,
        pendingValidationFloor: null,
        pendingReceivedAtMs: null,
        pendingReceiptSeq: null,
        floorTimer: null,
        graceTimer: null,
        placement: null,
        wins: p.wins ?? 0,
        rematchVote: 'pending',
      }));

    if (this.introDurationMs === 0) {
      this.enterPlayingPhase();
      return;
    }

    this.matchPhase = 'intro';
    this.introEndsAt = Date.now() + this.introDurationMs;
    this.callbacks.onStateChanged();

    this.introTimer = setTimeout(() => {
      this.introTimer = null;
      if (this.disposed || this.matchPhase !== 'intro') return;
      this.enterPlayingPhase();
    }, this.introDurationMs);
  }

  private enterPlayingPhase(): void {
    if (this.disposed) return;
    this.introEndsAt = null;
    this.matchPhase = 'playing';

    const now = Date.now();
    this.raceStartedAtMs = now;
    for (const player of this.players) {
      if (player.status !== 'racing') continue;
      this.startPlayerFloor(player, 1, now);
    }

    this.callbacks.onStateChanged();
  }

  private startPlayerFloor(
    player: TowerRushEnginePlayer,
    floor: number,
    nowMs = Date.now()
  ): void {
    this.clearPlayerTimers(player);
    player.currentFloor = floor;
    if (floor > player.highestFloorReached) {
      player.highestFloorReached = floor;
    }
    player.wrongAttemptsCurrentFloor = 0;
    player.latencyCompensatedMs = 0;
    player.isValidatingCurrentFloor = false;
    player.submissionSeq += 1;
    player.pendingValidationFloor = null;
    player.pendingReceivedAtMs = null;
    player.pendingReceiptSeq = null;
    player.floorStartedAtMs = nowMs;
    player.floorEndsAtMs = nowMs + this.floorDurationMs;

    const capturedMatchSeq = this.matchSeq;
    player.floorTimer = setTimeout(() => {
      player.floorTimer = null;
      if (
        this.disposed ||
        this.matchFinished ||
        this.matchSeq !== capturedMatchSeq ||
        this.matchPhase !== 'playing' ||
        player.status !== 'racing' ||
        player.currentFloor !== floor
      ) {
        return;
      }
      this.handlePlayerDeadlineReached(player, floor);
    }, this.floorDurationMs);
  }

  public async submitAnswer(
    playerId: string,
    floor: number,
    rawAnswer: string
  ): Promise<{ accepted: boolean; reason?: string }> {
    const receivedAtMs = Date.now();
    const receiptSeq = ++this.globalReceiptSeq;

    if (this.disposed || this.matchFinished) {
      return { accepted: false, reason: 'MATCH_FINISHED' };
    }
    if (this.matchPhase !== 'playing') {
      return { accepted: false, reason: 'MATCH_NOT_PLAYING' };
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player) {
      return { accepted: false, reason: 'PLAYER_NOT_FOUND' };
    }
    if (player.status !== 'racing') {
      return { accepted: false, reason: 'PLAYER_NOT_RACING' };
    }
    if (floor !== player.currentFloor) {
      return { accepted: false, reason: 'FLOOR_MISMATCH' };
    }
    if (player.isValidatingCurrentFloor) {
      return { accepted: false, reason: 'VALIDATION_IN_PROGRESS' };
    }

    const effectiveDeadline = this.getEffectiveDeadline(player);
    if (effectiveDeadline !== null && receivedAtMs > effectiveDeadline) {
      return { accepted: false, reason: 'FLOOR_EXPIRED' };
    }

    if (
      this.pendingWinner !== null &&
      player.currentFloor === this.totalFloors &&
      !isReceiptEarlier(
        receivedAtMs,
        receiptSeq,
        this.pendingWinner.receivedAtMs,
        this.pendingWinner.receiptSeq
      )
    ) {
      return { accepted: false, reason: 'WINNER_ARBITRATION_PENDING' };
    }

    const trimmed = typeof rawAnswer === 'string' ? rawAnswer.trim().slice(0, 140) : '';
    if (!trimmed) {
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'invalid',
        message: 'Escribe una respuesta antes de confirmar.',
      });
      return { accepted: false, reason: 'EMPTY_ANSWER' };
    }

    const preparedQuestion = this.questions[floor - 1];
    if (!preparedQuestion) {
      return { accepted: false, reason: 'INVALID_FLOOR' };
    }

    const dynamicAliasesByCanonicalId = this.getDynamicAliasesForTopic?.(
      preparedQuestion.question.topicId
    );

    // Fast strictly-synchronous local path (zero microtask gap!)
    const syncVerdict = validateTowerRushAnswerLocally({
      rawInput: trimmed,
      preparedQuestion,
      playerUsedAnswers: player.usedAnswers,
      dynamicAliasesByCanonicalId,
    });

    if (syncVerdict) {
      this.applyVerdict(
        player,
        preparedQuestion,
        trimmed,
        receivedAtMs,
        receiptSeq,
        syncVerdict
      );
      return { accepted: true };
    }

    // Async Gemini path with per-player submission guard and final-floor arbitration metadata
    player.submissionSeq += 1;
    const capturedSeq = player.submissionSeq;
    const capturedMatchSeq = this.matchSeq;
    const capturedFloor = player.currentFloor;

    player.isValidatingCurrentFloor = true;
    player.pendingValidationFloor = capturedFloor;
    player.pendingReceivedAtMs = receivedAtMs;
    player.pendingReceiptSeq = receiptSeq;
    this.callbacks.onStateChanged();

    const verdict = await validateTowerRushAnswer({
      rawInput: trimmed,
      preparedQuestion,
      playerUsedAnswers: player.usedAnswers,
      dynamicAliasesByCanonicalId,
      validateAnswerFn: this.validateAnswerFn,
      accountPlayerId: player.accountPlayerId,
      skipLocal: true,
    });

    if (
      this.disposed ||
      this.matchFinished ||
      this.matchSeq !== capturedMatchSeq ||
      this.matchPhase !== 'playing' ||
      player.status !== 'racing' ||
      player.currentFloor !== capturedFloor ||
      player.submissionSeq !== capturedSeq
    ) {
      return { accepted: false, reason: 'STALE_VALIDATION' };
    }

    const resolvedAt = Date.now();
    const actualLatencyMs = Math.max(0, resolvedAt - receivedAtMs);
    const remainingCap = Math.max(
      0,
      this.maxLatencyCompensationMs - player.latencyCompensatedMs
    );
    player.latencyCompensatedMs += Math.min(actualLatencyMs, remainingCap);
    player.isValidatingCurrentFloor = false;
    player.pendingValidationFloor = null;
    player.pendingReceivedAtMs = null;
    player.pendingReceiptSeq = null;

    this.applyVerdict(
      player,
      preparedQuestion,
      trimmed,
      receivedAtMs,
      receiptSeq,
      verdict
    );

    if (
      !this.matchFinished &&
      this.matchPhase === 'playing' &&
      player.status === 'racing' &&
      player.currentFloor === capturedFloor &&
      player.floorEndsAtMs !== null &&
      Date.now() >= player.floorEndsAtMs
    ) {
      this.handlePlayerDeadlineReached(player, capturedFloor);
    } else {
      this.tryFinalizePendingWinner();
    }

    return { accepted: true };
  }

  private applyVerdict(
    player: TowerRushEnginePlayer,
    preparedQuestion: TowerRushPreparedQuestion,
    rawInput: string,
    receivedAtMs: number,
    receiptSeq: number,
    verdict: ValidationResult
  ): void {
    const floor = preparedQuestion.floor;

    if (verdict.connectionError) {
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'error',
        message:
          verdict.reason ||
          'Error temporal de conexión con el validador IA. Intenta de nuevo.',
      });
      this.callbacks.onStateChanged();
      return;
    }

    if (verdict.alreadyUsed) {
      player.wrongAttempts += 1;
      player.wrongAttemptsCurrentFloor += 1;
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'duplicate_self',
        message:
          verdict.reason ||
          'Ya utilizaste esa respuesta correcta anteriormente en esta partida.',
      });
      this.callbacks.onStateChanged();
      return;
    }

    if (!verdict.isValid) {
      player.wrongAttempts += 1;
      player.wrongAttemptsCurrentFloor += 1;
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'invalid',
        message: verdict.reason || 'Respuesta incorrecta. ¡Sigue intentando!',
      });
      this.callbacks.onStateChanged();
      return;
    }

    const normalizedId = resolveEquivalentCanonicalId(verdict.canonicalId);
    const entity = preparedQuestion.allowedEntitiesById.get(normalizedId);
    if (
      !normalizedId ||
      !entity ||
      !preparedQuestion.allowedCanonicalIds.has(normalizedId) ||
      player.usedCanonicalIds.has(normalizedId)
    ) {
      player.wrongAttempts += 1;
      player.wrongAttemptsCurrentFloor += 1;
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'invalid',
        message: 'No se pudo verificar esa respuesta para este piso.',
      });
      this.callbacks.onStateChanged();
      return;
    }

    const elapsedMs =
      player.floorStartedAtMs !== null
        ? Math.max(0, receivedAtMs - player.floorStartedAtMs)
        : 0;

    const usedRecord: UsedAnswerRecord = {
      level: floor,
      canonicalId: normalizedId,
      canonicalName: entity.canonicalName,
      rawInput,
      aliases: [...entity.aliases],
      questionPrompt: preparedQuestion.question.prompt,
    };

    // Final floor: enter winner arbitration instead of blindly declaring winner
    if (floor === this.totalFloors) {
      if (
        this.pendingWinner === null ||
        isReceiptEarlier(
          receivedAtMs,
          receiptSeq,
          this.pendingWinner.receivedAtMs,
          this.pendingWinner.receiptSeq
        )
      ) {
        this.pendingWinner = {
          playerId: player.id,
          receivedAtMs,
          receiptSeq,
          canonicalId: normalizedId,
          canonicalName: entity.canonicalName,
          usedRecord,
          answerElapsedMs: elapsedMs,
        };
      }

      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'accepted',
        message: `¡Correcto: ${entity.canonicalName}!`,
        canonicalAnswer: entity.canonicalName,
      });

      this.tryFinalizePendingWinner();
      return;
    }

    // Intermediate floor: register individual answer and advance immediately
    player.usedCanonicalIds.add(normalizedId);
    player.usedAnswers.push(usedRecord);
    player.floorsCompletedByAnswer += 1;
    player.correctAnswers += 1;
    player.totalCorrectTimeMs += elapsedMs;

    this.callbacks.onPrivatePlayerMessage(player.id, {
      type: 'rush:answer-feedback',
      floor,
      status: 'accepted',
      message: `¡Correcto: ${entity.canonicalName}! Subes al piso ${floor + 1}.`,
      canonicalAnswer: entity.canonicalName,
    });

    this.startPlayerFloor(player, floor + 1);
    this.callbacks.onStateChanged();
  }

  private hasEarlierInFlightFinalValidation(
    targetMs: number,
    targetSeq: number,
    excludePlayerId: string
  ): boolean {
    for (const p of this.players) {
      if (p.id === excludePlayerId) continue;
      if (p.status !== 'racing') continue;
      if (p.currentFloor !== this.totalFloors) continue;
      if (!p.isValidatingCurrentFloor) continue;
      if (p.pendingValidationFloor !== this.totalFloors) continue;
      if (p.pendingReceivedAtMs === null || p.pendingReceiptSeq === null) continue;
      if (
        isReceiptEarlier(
          p.pendingReceivedAtMs,
          p.pendingReceiptSeq,
          targetMs,
          targetSeq
        )
      ) {
        return true;
      }
    }
    return false;
  }

  private tryFinalizePendingWinner(): void {
    if (this.disposed || this.matchFinished) return;
    const candidate = this.pendingWinner;
    if (!candidate) return;

    if (
      this.hasEarlierInFlightFinalValidation(
        candidate.receivedAtMs,
        candidate.receiptSeq,
        candidate.playerId
      )
    ) {
      // Wait for earlier final-floor Gemini validation(s) to resolve or expire grace
      this.callbacks.onStateChanged();
      return;
    }

    const winner = this.players.find((p) => p.id === candidate.playerId);
    if (!winner) {
      this.pendingWinner = null;
      this.checkAllLockedOrLeft();
      return;
    }

    // Commit winner's final floor stats and end match immediately
    winner.usedCanonicalIds.add(candidate.canonicalId);
    winner.usedAnswers.push(candidate.usedRecord);
    winner.floorsCompletedByAnswer += 1;
    winner.correctAnswers += 1;
    winner.totalCorrectTimeMs += candidate.answerElapsedMs;
    winner.status = 'won';
    winner.wins += 1;

    this.hasWinner = true;
    this.winnerPlayerId = winner.id;
    this.winnerElapsedMs =
      this.raceStartedAtMs !== null
        ? Math.max(0, candidate.receivedAtMs - this.raceStartedAtMs)
        : null;
    this.pendingWinner = null;

    this.finishMatch('race_win');
  }

  private handlePlayerDeadlineReached(
    player: TowerRushEnginePlayer,
    floor: number
  ): void {
    if (
      this.disposed ||
      this.matchFinished ||
      this.matchPhase !== 'playing' ||
      player.status !== 'racing' ||
      player.currentFloor !== floor
    ) {
      return;
    }

    const now = Date.now();
    const hardCap = (player.floorEndsAtMs ?? now) + this.maxLatencyCompensationMs;
    const effective = this.getEffectiveDeadline(player) ?? now;

    if (player.isValidatingCurrentFloor && now < hardCap) {
      const waitUntil = Math.min(hardCap, now + this.maxLatencyCompensationMs);
      if (player.graceTimer) {
        clearTimeout(player.graceTimer);
      }
      const capturedMatchSeq = this.matchSeq;
      player.graceTimer = setTimeout(() => {
        player.graceTimer = null;
        if (
          this.disposed ||
          this.matchFinished ||
          this.matchSeq !== capturedMatchSeq ||
          this.matchPhase !== 'playing' ||
          player.status !== 'racing' ||
          player.currentFloor !== floor
        ) {
          return;
        }
        // Hard cap reached: discard late in-flight validation and enforce timeout
        player.submissionSeq += 1;
        player.isValidatingCurrentFloor = false;
        player.pendingValidationFloor = null;
        player.pendingReceivedAtMs = null;
        player.pendingReceiptSeq = null;
        this.enforceFloorTimeout(player, floor);
      }, Math.max(10, waitUntil - now));
      this.callbacks.onStateChanged();
      return;
    }

    if (now < Math.min(hardCap, effective)) {
      const delay = Math.max(10, Math.min(hardCap, effective) - now);
      if (player.graceTimer) {
        clearTimeout(player.graceTimer);
      }
      const capturedMatchSeq = this.matchSeq;
      player.graceTimer = setTimeout(() => {
        player.graceTimer = null;
        if (
          this.disposed ||
          this.matchFinished ||
          this.matchSeq !== capturedMatchSeq ||
          this.matchPhase !== 'playing' ||
          player.status !== 'racing' ||
          player.currentFloor !== floor
        ) {
          return;
        }
        this.handlePlayerDeadlineReached(player, floor);
      }, delay);
      this.callbacks.onStateChanged();
      return;
    }

    player.submissionSeq += 1;
    player.isValidatingCurrentFloor = false;
    player.pendingValidationFloor = null;
    player.pendingReceivedAtMs = null;
    player.pendingReceiptSeq = null;
    this.enforceFloorTimeout(player, floor);
  }

  private enforceFloorTimeout(
    player: TowerRushEnginePlayer,
    floor: number
  ): void {
    if (this.disposed || this.matchFinished) return;
    this.clearPlayerTimers(player);

    if (floor < this.totalFloors) {
      // Auto-advance without consuming a canonical answer
      this.callbacks.onPrivatePlayerMessage(player.id, {
        type: 'rush:answer-feedback',
        floor,
        status: 'error',
        message: `Tiempo agotado en el piso ${floor}. Avanzas al piso ${floor + 1}.`,
      });
      this.startPlayerFloor(player, floor + 1);
      this.callbacks.onStateChanged();
      return;
    }

    // Final floor timeout: lock player permanently out of winning
    player.status = 'locked_timeout';
    player.floorEndsAtMs = null;
    player.floorStartedAtMs = null;
    this.callbacks.onPrivatePlayerMessage(player.id, {
      type: 'rush:answer-feedback',
      floor,
      status: 'error',
      message: 'Se agotó el tiempo en el último piso. Quedas bloqueado.',
    });

    // If a pendingWinner was waiting on this player's earlier submission, finalize now
    this.tryFinalizePendingWinner();
    if (!this.matchFinished) {
      this.checkAllLockedOrLeft();
    }
  }

  private checkAllLockedOrLeft(): void {
    if (this.disposed || this.matchFinished || this.matchPhase !== 'playing') return;
    if (this.pendingWinner !== null) return;

    const anyRacing = this.players.some((p) => p.status === 'racing');
    if (!anyRacing) {
      this.hasWinner = false;
      this.winnerPlayerId = null;
      this.winnerElapsedMs = null;
      this.finishMatch('all_locked');
      return;
    }

    this.callbacks.onStateChanged();
  }

  private finishMatch(finishReason: 'race_win' | 'all_locked'): void {
    if (this.disposed || this.matchFinished) return;
    this.matchFinished = true;
    this.matchSeq += 1;
    this.clearMatchRunTimers();

    for (const p of this.players) {
      p.isValidatingCurrentFloor = false;
      p.pendingValidationFloor = null;
      p.pendingReceivedAtMs = null;
      p.pendingReceiptSeq = null;
      p.floorEndsAtMs = null;
      if (p.status === 'racing') {
        p.status = 'finished';
      }
      p.rematchVote = 'pending';
    }

    const ordered = this.computeOrderedRanking();
    ordered.forEach((p, idx) => {
      p.placement = idx + 1;
    });

    const winner = this.hasWinner
      ? ordered.find((p) => p.id === this.winnerPlayerId) ?? null
      : null;

    const finalQuestion = this.questions[this.totalFloors - 1];
    const podiumPlayers: OnlineRoomPlayer[] = ordered.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      lives: 0,
      maxLives: 0,
      eliminated: p.status === 'locked_timeout' || p.status === 'left',
      eliminatedAtOrder: null,
      floorsCleared: p.floorsCompletedByAnswer,
      score: p.floorsCompletedByAnswer * 100,
      fastestSeconds:
        p.correctAnswers > 0
          ? Number((p.totalCorrectTimeMs / 1000 / p.correctAnswers).toFixed(2))
          : null,
      towersSurvived: p.status === 'won' ? 1 : 0,
      wins: p.wins,
    }));

    this.lastResult = {
      winnerPlayerId: winner?.id ?? '',
      winnerPlayerIds: winner ? [winner.id] : [],
      isTie: !winner,
      winnerName: winner?.name ?? '',
      winnerSlot: winner?.slot ?? 0,
      finishReason,
      decisiveFloor: this.totalFloors,
      decisivePrompt: finalQuestion.question.prompt,
      decisiveTopicId: this.topicId,
      decisiveTopicName: this.topicName,
      decisiveValidAnswers: Array.from(finalQuestion.allowedEntitiesById.values())
        .map((e) => e.canonicalName)
        .slice(0, 4),
      podium: podiumPlayers,
      totalFloorsCleared: ordered.reduce((sum, p) => sum + p.floorsCompletedByAnswer, 0),
      totalTowersPlayed: 1,
      towerHistory: [],
    };

    this.matchPhase = 'podium';
    this.rematchEndsAt = null;
    this.callbacks.onStateChanged();
    this.callbacks.onMatchFinished({
      orderedPlayers: ordered,
      winnerId: winner?.id ?? null,
      hasWinner: Boolean(winner),
      finishReason,
    });
  }

  private computeOrderedRanking(): TowerRushEnginePlayer[] {
    return [...this.players].sort((a, b) => {
      if (this.hasWinner) {
        if (a.status === 'won' && b.status !== 'won') return -1;
        if (b.status === 'won' && a.status !== 'won') return 1;
      }
      if (b.floorsCompletedByAnswer !== a.floorsCompletedByAnswer) {
        return b.floorsCompletedByAnswer - a.floorsCompletedByAnswer;
      }
      if (b.highestFloorReached !== a.highestFloorReached) {
        return b.highestFloorReached - a.highestFloorReached;
      }
      if (a.totalCorrectTimeMs !== b.totalCorrectTimeMs) {
        return a.totalCorrectTimeMs - b.totalCorrectTimeMs;
      }
      if (a.wrongAttempts !== b.wrongAttempts) {
        return a.wrongAttempts - b.wrongAttempts;
      }
      return a.slot - b.slot;
    });
  }

  public setPlayerConnection(playerId: string, connected: boolean): void {
    if (this.disposed) return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.status === 'left') return;
    player.connected = connected;

    // Unexpected disconnect during racing keeps timer & status untouched
    this.callbacks.onStateChanged();
  }

  public handlePlayerLeave(playerId: string): boolean {
    if (this.disposed) return false;
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;

    player.connected = false;
    player.status = 'left';
    player.isValidatingCurrentFloor = false;
    player.submissionSeq += 1;
    player.pendingValidationFloor = null;
    player.pendingReceivedAtMs = null;
    player.pendingReceiptSeq = null;
    player.floorEndsAtMs = null;
    this.clearPlayerTimers(player);

    if (this.matchPhase === 'podium') {
      if (this.players.every((p) => p.status === 'left')) {
        this.clearAllTimers();
        this.matchPhase = 'closed';
        this.callbacks.onRoomClosed('Todos los jugadores salieron de la sala.');
      } else {
        this.callbacks.onStateChanged();
      }
      return true;
    }

    if (this.matchPhase === 'playing' && !this.matchFinished) {
      if (this.pendingWinner?.playerId === player.id) {
        // Already submitted winning answer before leaving; let arbitration finalize if valid
        this.tryFinalizePendingWinner();
        return true;
      }
      this.tryFinalizePendingWinner();
      if (!this.matchFinished) {
        this.checkAllLockedOrLeft();
      }
      return true;
    }

    this.callbacks.onStateChanged();
    return true;
  }

  public voteRematch(_playerId: string, _accept: boolean): boolean {
    return false;
  }

  public returnToLobby(): boolean {
    if (this.disposed || this.matchPhase !== 'podium') return false;
    this.clearAllTimers();
    this.matchPhase = 'closed';
    this.rematchEndsAt = null;
    this.callbacks.onReturnToLobby();
    return true;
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

  /**
   * Serializes strictly per receiving player socket.
   * Never exposes full question sequence, future floors, allowedCanonicalIds,
   * allowedEntitiesById, or other players' private used answers.
   */
  public serializeForPlayer(viewerPlayerId: string): TowerRushPublicState {
    const viewer = this.players.find((p) => p.id === viewerPlayerId) ?? null;
    const canSeeQuestion =
      this.matchPhase === 'playing' &&
      viewer !== null &&
      viewer.status === 'racing';

    const prepared = canSeeQuestion
      ? this.questions[viewer.currentFloor - 1]
      : undefined;

    const myQuestion = prepared
      ? {
          ...toPublicTowerRushQuestion(prepared),
          level: prepared.floor,
          difficulty: getDifficultyForLevel(prepared.floor),
        }
      : null;

    const myUsedAnswers = viewer
      ? viewer.usedAnswers.map((u) => u.canonicalName)
      : [];

    const publicPlayers: TowerRushPlayerPublicState[] = this.players.map((p) => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      status: p.status,
      currentFloor: p.currentFloor,
      highestFloorReached: p.highestFloorReached,
      floorsCompletedByAnswer: p.floorsCompletedByAnswer,
      correctAnswers: p.correctAnswers,
      wrongAttempts: p.wrongAttempts,
      wrongAttemptsCurrentFloor: p.wrongAttemptsCurrentFloor,
      isValidatingCurrentFloor: p.isValidatingCurrentFloor,
      floorStartedAtMs: p.floorStartedAtMs,
      floorEndsAt: p.floorEndsAtMs,
      effectiveDeadlineAt: this.getEffectiveDeadline(p),
      totalCorrectTimeMs: p.totalCorrectTimeMs,
      placement: p.placement,
      wins: p.wins,
      rematchVote: p.rematchVote,
    }));

    const questionRecap: TowerRushQuestionRecap[] | undefined =
      this.matchPhase === 'podium'
        ? this.questions.map((prep) => {
            const seenNames = new Set<string>();
            const possibleAnswers: string[] = [];
            for (const ka of prep.question.knownAnswers) {
              const name = ka.canonicalName.trim();
              if (!name) continue;
              const lower = name.toLowerCase();
              if (seenNames.has(lower)) continue;
              seenNames.add(lower);
              possibleAnswers.push(name);
            }
            const mostObviousAnswer =
              (prep.question.mostObviousAnswer ?? '').trim() ||
              possibleAnswers[0] ||
              null;
            return {
              floor: prep.floor,
              question: prep.question.prompt,
              possibleAnswers,
              mostObviousAnswer,
            };
          })
        : undefined;

    return {
      matchPhase: this.matchPhase,
      totalFloors: this.totalFloors,
      introEndsAt: this.introEndsAt,
      rematchEndsAt: this.rematchEndsAt,
      myQuestion,
      myUsedAnswers,
      players: publicPlayers,
      winnerPlayerId: this.winnerPlayerId,
      hasWinner: this.hasWinner,
      winnerElapsedMs: this.hasWinner ? this.winnerElapsedMs : null,
      ...(questionRecap ? { questionRecap } : {}),
    };
  }

  private clearPlayerTimers(player: TowerRushEnginePlayer): void {
    if (player.floorTimer) {
      clearTimeout(player.floorTimer);
      player.floorTimer = null;
    }
    if (player.graceTimer) {
      clearTimeout(player.graceTimer);
      player.graceTimer = null;
    }
  }

  private clearMatchRunTimers(): void {
    if (this.introTimer) {
      clearTimeout(this.introTimer);
      this.introTimer = null;
    }
    for (const p of this.players) {
      this.clearPlayerTimers(p);
    }
  }

  private clearAllTimers(): void {
    this.clearMatchRunTimers();
  }
}
