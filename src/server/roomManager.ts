import crypto from 'node:crypto';
import { DEFAULT_AVATAR_ID, isValidAvatarId } from '../game/avatarCatalog.ts';
import {
  DEFAULT_GENERAL_TOWER_ID,
  getDefaultTowerIdForTopic,
  isValidTowerId,
  type TowerId,
} from '../game/towerIds.ts';
import {
  ALL_TOPICS,
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
  getTopicById,
} from '../game/catalog.ts';
import {
  isAvatarUnlockedForPlayer,
  resolveSafeActiveAvatarId,
} from '../game/economyRules.ts';
import {
  buildInfiniteLocalFallbackQuestion,
  buildInfiniteSeedQuestions,
  mergeUniqueUpcomingQuestions,
  selectPredictiveFloor7Question,
} from '../game/questionBank.ts';
import {
  calculateLevelScore,
  getDifficultyForLevel,
  getInfiniteTrapTier,
  LOCAL_BANK_MAX_FLOOR,
  QUESTION_TIME_LIMIT_SECONDS,
  TOTAL_TOWER_LEVELS,
} from '../game/scoring.ts';
import type {
  OnlineRoomChatMessage,
  OnlineRoomFeedback,
  OnlineRoomFloor,
  OnlineRoomMode,
  OnlineRoomPhase,
  OnlineRoomPlayer,
  OnlineRoomPreview,
  OnlineRoomResult,
  OnlineRoomRouletteState,
  OnlineRoomState,
  OnlineRoomUsedAnswer,
  OnlineTopicSelectionMode,
  PublicRoomSummaryDTO,
  RoomVisibility,
  ServerRoomMessage,
  TowerRushTowerFloors,
  CapitanOtakuWinMode,
  CapitanOtakuRoundsOption,
  CapitanOtakuTargetScoreOption,
  CapitanOtakuTurnSecondsOption,
} from '../game/roomTypes.ts';
import type { AiQuestionBankIndex } from './aiQuestionBankService.ts';
import {
  CapitanOtakuMatchEngine,
  CAPITAN_OTAKU_DEFAULT_TARGET_SCORE,
  CAPITAN_OTAKU_MAX_ROUNDS,
  CAPITAN_OTAKU_MIN_ROUNDS,
  CAPITAN_OTAKU_POINTS_MODE_QUESTION_BUFFER,
  CAPITAN_OTAKU_REVEAL_DURATION_MS,
  CAPITAN_OTAKU_REVEAL_SUSPENSE_MS,
  CAPITAN_OTAKU_TOTAL_ROUNDS,
  type CapitanOtakuPlayerAction,
} from './capitanOtakuMatchEngine.ts';
import {
  CapitanOtakuQuestionProvider,
  type CapitanOtakuQuestionSource,
} from './capitanOtakuQuestionProvider.ts';
import type { CapitanOtakuRepository } from './capitanOtakuRepository.ts';
import {
  TowerRushMatchEngine,
  type TowerRushMatchInitPlayer,
} from './towerRushMatchEngine.ts';
import { prepareTowerRushSequence } from './towerRushQuestionProvider.ts';
import { VersusMatchEngine } from './versusMatchEngine.ts';
import { VersusInfiniteQuestionQueue } from './versusQuestionProvider.ts';
import type {
  RoulettePoolFilter,
  SurvivalSeatSlot,
  SurvivalTowerRecord,
  TopicDefinition,
  TowerQuestion,
  UsedAnswerRecord,
  VersusTeam,
} from '../game/types.ts';
import {
  generateInfiniteNextQuestionsWithAI,
  validateAnswerWithAI,
} from './geminiService.ts';
import type {
  RecordPlayerQuestionInput,
  RecordQuestionOutcomeInput,
} from './questionAnalyticsService.ts';
import type { OnlineOutcomeStatus } from '../game/economyRules.ts';
import type { ServerVerifiedMatchInput } from './db/matchRepository.ts';
import type { UpsertRoomSnapshotInput } from './db/roomSnapshotRepository.ts';
import { logServerWarn, safeSecretEquals } from './security/safeLogger.ts';

export interface TournamentRoomContext {
  readonly tournamentId: string;
  readonly matchId: string;
  readonly roundNumber: number;
  readonly allowedPlayerIds: readonly [string, string];
  readonly preloadedQuestions: readonly TowerQuestion[];
  readonly roundSeed: string;
  readonly onMatchFinished?: (params: {
    tournamentId: string;
    matchId: string;
    roundNumber: number;
    isTie: boolean;
    winnerAccountPlayerId: string | null;
    loserAccountPlayerId: string | null;
    finishReason: 'versus_win' | 'forfeit';
  }) => void;
}

export interface RoomSocketLike {
  readyState: number;
  send(data: string): void;
  close?(code?: number, reason?: string): void;
}

export interface RoomPersistenceHooks {
  onSnapshot?: (snapshot: UpsertRoomSnapshotInput) => void | Promise<void>;
  onRoomClosed?: (
    roomCode: string,
    status: 'expired' | 'finished',
    reason?: string
  ) => void | Promise<void>;
  onMatchFinished?: (input: ServerVerifiedMatchInput) => void | Promise<void>;
}

const WS_OPEN_STATE = 1;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_ACTIVE_ROOMS = 200;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;
const ROULETTE_DURATION_MS = 3600;
const INTRO_COVER_DURATION_MS = 3000;
const FLOOR_TRANSITION_MS = 820;

interface InternalPlayer extends OnlineRoomPlayer {
  token: string;
  accountPlayerId: string | null;
  unlockedAvatarIds: string[];
  avatarId: string;
  correctAnswers: number;
  wrongAttempts: number;
  currentStreak: number;
  bestStreak: number;
  outcomeStatus: OnlineOutcomeStatus;
  socket: RoomSocketLike | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface InternalRoom {
  roomId: string;
  code: string;
  mode: OnlineRoomMode;
  visibility: RoomVisibility;
  phase: OnlineRoomPhase;
  hostPlayerId: string;
  topicMode: OnlineTopicSelectionMode;
  selectedTopicId: string;
  selectedTowerId: TowerId;
  towerOverriddenByHost: boolean;
  towerFloors: TowerRushTowerFloors;
  captainWinMode: CapitanOtakuWinMode;
  captainRounds: CapitanOtakuRoundsOption;
  captainTargetScore: CapitanOtakuTargetScoreOption;
  captainTurnSeconds: CapitanOtakuTurnSecondsOption;
  poolFilter: RoulettePoolFilter;
  initialLives: number;
  roundNumber: number;
  seriesMatchesPlayed: number;
  matchStartedAt: number | null;
  players: InternalPlayer[];
  departedPlayers: InternalPlayer[];
  activePlayerId: string | null;
  activeFloorNumber: number;
  currentTopicId: string | null;
  currentTopicName: string | null;
  questionQueue: TowerQuestion[];
  currentQuestion: TowerQuestion | null;
  usedAnswers: UsedAnswerRecord[];
  publicUsedAnswers: OnlineRoomUsedAnswer[];
  floors: OnlineRoomFloor[];
  playedTopicIds: string[];
  towerHistory: SurvivalTowerRecord[];
  eliminationCount: number;
  turnEndsAt: number | null;
  turnStartedAtMs?: number | null;
  turnWrongAttempts?: number;
  remainingMsWhileValidating: number | null;
  introEndsAt: number | null;
  introSource: 'manual' | 'roulette' | null;
  isValidating: boolean;
  isTransitioning: boolean;
  ascendingLevel: number | null;
  feedback: OnlineRoomFeedback | null;
  feedbackCounter: number;
  roulette: OnlineRoomRouletteState | null;
  result: OnlineRoomResult | null;
  chatMessages: OnlineRoomChatMessage[];
  versusEngine: VersusMatchEngine | null;
  towerRushEngine: TowerRushMatchEngine | null;
  captainOtakuEngine: CapitanOtakuMatchEngine | null;
  captainQuestionSources: Map<string, CapitanOtakuQuestionSource>;
  captainTurnTimer: ReturnType<typeof setTimeout> | null;
  captainRevealTimer: ReturnType<typeof setTimeout> | null;
  captainRevealTimerGeneration: number | null;
  captainPersistedRevealGenerations: Set<number>;
  captainOpChain: Promise<void>;
  captainMatchPersisted: boolean;
  tournamentContext?: TournamentRoomContext | null;
  tournamentStarted?: boolean;
  tournamentReleaseTimer?: ReturnType<typeof setTimeout> | null;
  prepareSeq: number;
  lastActivityAt: number;
  turnTimer: ReturnType<typeof setTimeout> | null;
  phaseTimer: ReturnType<typeof setTimeout> | null;
  prefetchingFloor: number | null;
  recentPromptsByTopic: Map<string, string[]>;
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code);
}

export function sanitizePlayerName(
  raw: unknown,
  fallback: string,
  maxLength = 18
): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : fallback;
}

function safeTokenEquals(expected: string, provided: string): boolean {
  return safeSecretEquals(expected, provided);
}

function getMaxPlayersForMode(_mode: OnlineRoomMode): number {
  return 4;
}

function resolveAuthorizedAvatar(
  requestedAvatarId: string | undefined,
  accountPlayerId: string | null,
  unlockedAvatarIds: readonly string[] | undefined,
  allowAllAvatarsInDev = false
): string {
  if (allowAllAvatarsInDev) {
    return requestedAvatarId && isValidAvatarId(requestedAvatarId)
      ? requestedAvatarId
      : DEFAULT_AVATAR_ID;
  }
  // Guests are strictly restricted to the default starter avatar (never trust pilotPreviewAvailable)
  if (!accountPlayerId) {
    return DEFAULT_AVATAR_ID;
  }
  const safeUnlocked =
    unlockedAvatarIds && unlockedAvatarIds.length > 0
      ? unlockedAvatarIds
      : [DEFAULT_AVATAR_ID];
  if (!requestedAvatarId || !isValidAvatarId(requestedAvatarId)) {
    return resolveSafeActiveAvatarId(DEFAULT_AVATAR_ID, safeUnlocked);
  }
  return isAvatarUnlockedForPlayer(requestedAvatarId, safeUnlocked)
    ? requestedAvatarId
    : resolveSafeActiveAvatarId(DEFAULT_AVATAR_ID, safeUnlocked);
}

function getPoolTopics(filter: RoulettePoolFilter): TopicDefinition[] {
  if (filter === 'franchise') return FRANCHISE_TOPICS;
  if (filter === 'category') return CATEGORY_TOPICS;
  return ALL_TOPICS;
}

function getDecisiveValidAnswers(
  question: TowerQuestion | null,
  usedAnswers: UsedAnswerRecord[]
): string[] {
  if (!question) return [];
  const usedIds = new Set(usedAnswers.map((u) => u.canonicalId));
  const escapes = question.knownAnswers
    .filter((k) => !usedIds.has(k.canonicalId))
    .map((k) => k.canonicalName)
    .slice(0, 4);
  if (escapes.length > 0) return escapes;
  return question.obviousAnswers.slice(0, 3);
}

export interface QuickMatchQueueEntry {
  readonly id: string;
  readonly key: string;
  readonly mode: OnlineRoomMode;
  readonly socket: RoomSocketLike;
  readonly playerName: string;
  readonly avatarId?: string;
  readonly accountPlayerId: string | null;
  readonly accountUsername: string | null;
  readonly needsUsernameSetup: boolean;
  readonly unlockedAvatarIds?: string[];
  readonly enqueuedAt: number;
}

export function buildQuickMatchCompatibilityKey(params: {
  mode: OnlineRoomMode;
  maxPlayers: number;
  topicMode: OnlineTopicSelectionMode;
  selectedTopicId?: string;
  poolFilter: RoulettePoolFilter;
  towerFloors?: TowerRushTowerFloors;
  initialLives?: number;
  captainWinMode?: CapitanOtakuWinMode;
  captainRounds?: CapitanOtakuRoundsOption;
  captainTargetScore?: CapitanOtakuTargetScoreOption;
  captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
}): string {
  const parts: string[] = [`mode:${params.mode}`, `cap:${params.maxPlayers}`];
  if (params.mode === 'versus') {
    parts.push(`topicMode:${params.topicMode}`);
    if (params.topicMode === 'manual') {
      parts.push(`topic:${params.selectedTopicId ?? ''}`);
    } else {
      parts.push(`pool:${params.poolFilter}`);
    }
  } else if (params.mode === 'survival') {
    parts.push(`lives:${params.initialLives ?? 3}`);
    parts.push(`pool:${params.poolFilter}`);
  } else if (params.mode === 'tower-rush') {
    parts.push(`floors:${params.towerFloors ?? 7}`);
    parts.push(`topicMode:${params.topicMode}`);
    if (params.topicMode === 'manual') {
      parts.push(`topic:${params.selectedTopicId ?? ''}`);
    } else {
      parts.push(`pool:${params.poolFilter}`);
    }
  } else if (params.mode === 'capitan-otaku') {
    const winMode = params.captainWinMode ?? 'rounds';
    parts.push(`win:${winMode}`);
    if (winMode === 'points') {
      parts.push(`target:${params.captainTargetScore ?? CAPITAN_OTAKU_DEFAULT_TARGET_SCORE}`);
    } else {
      parts.push(`rounds:${params.captainRounds ?? CAPITAN_OTAKU_TOTAL_ROUNDS}`);
    }
    parts.push(`turn:${params.captainTurnSeconds ?? 15}`);
  }
  return parts.join('|');
}

export function getDefaultQuickMatchConfig(mode: OnlineRoomMode): {
  mode: OnlineRoomMode;
  maxPlayers: number;
  topicMode: OnlineTopicSelectionMode;
  poolFilter: RoulettePoolFilter;
  towerFloors?: TowerRushTowerFloors;
  initialLives?: number;
  captainWinMode?: CapitanOtakuWinMode;
  captainRounds?: CapitanOtakuRoundsOption;
} {
  const maxPlayers = getMaxPlayersForMode(mode);
  if (mode === 'survival') {
    return { mode, maxPlayers, topicMode: 'roulette', poolFilter: 'all', initialLives: 3 };
  }
  if (mode === 'tower-rush') {
    return { mode, maxPlayers, topicMode: 'roulette', poolFilter: 'all', towerFloors: 7 };
  }
  if (mode === 'capitan-otaku') {
    return {
      mode,
      maxPlayers,
      topicMode: 'roulette',
      poolFilter: 'all',
      captainWinMode: 'rounds',
      captainRounds: CAPITAN_OTAKU_TOTAL_ROUNDS as CapitanOtakuRoundsOption,
    };
  }
  return { mode: 'versus', maxPlayers, topicMode: 'roulette', poolFilter: 'all' };
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly tournamentMatchRooms = new Map<string, string>();
  private readonly socketMembership = new Map<
    RoomSocketLike,
    { code: string; playerId: string }
  >();
  private readonly quickMatchQueue: QuickMatchQueueEntry[] = [];
  private readonly directorySubscribers = new Map<OnlineRoomMode, Set<RoomSocketLike>>();
  private readonly pendingDirectoryModes = new Set<OnlineRoomMode>();
  private readonly lastDirectoryPayloadByMode = new Map<OnlineRoomMode, string>();
  private directoryFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly gcInterval: ReturnType<typeof setInterval>;
  private readonly options: {
    useAi?: boolean;
    introDurationMs?: number;
    versusRoundDurationMs?: number;
    versusRevealDurationMs?: number;
    versusRematchDurationMs?: number;
    versusMaxLatencyCompensationMs?: number;
    towerRushFloorDurationMs?: number;
    towerRushMaxLatencyCompensationMs?: number;
    captainIntroDurationMs?: number;
    captainRevealDurationMs?: number;
    captainRevealSuspenseDurationMs?: number;
    captainQuestionProvider?: CapitanOtakuQuestionProvider;
    captainRepository?: CapitanOtakuRepository;
    versusQuestionQueue?: VersusInfiniteQuestionQueue;
    lobbyDisconnectGraceMs?: number;
    directoryFlushMs?: number;
    allowAllAvatarsInDev?: boolean;
    validateAnswer?: typeof validateAnswerWithAI;
    getDynamicAliasesForTopic?: (
      topicId: string
    ) => ReadonlyMap<string, readonly string[]> | undefined;
    onQuestionAnalytics?: (event: RecordQuestionOutcomeInput) => void;
    onPlayerQuestion?: (event: RecordPlayerQuestionInput) => void;
    onAiBankQuestionExposed?: (info: {
      eventId: string;
      question: TowerQuestion;
    }) => void;
    generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
    aiQuestionBankIndex?: AiQuestionBankIndex;
    onAiBankQuestionServed?: (info: { topicId: string; questionKey: string }) => void;
    persistenceHooks?: RoomPersistenceHooks;
  };

  constructor(
    options: {
      useAi?: boolean;
      introDurationMs?: number;
      versusRoundDurationMs?: number;
      versusRevealDurationMs?: number;
      versusRematchDurationMs?: number;
      versusMaxLatencyCompensationMs?: number;
      towerRushFloorDurationMs?: number;
      towerRushMaxLatencyCompensationMs?: number;
      captainIntroDurationMs?: number;
      captainRevealDurationMs?: number;
      captainRevealSuspenseDurationMs?: number;
      captainQuestionProvider?: CapitanOtakuQuestionProvider;
      captainRepository?: CapitanOtakuRepository;
      versusQuestionQueue?: VersusInfiniteQuestionQueue;
      lobbyDisconnectGraceMs?: number;
      directoryFlushMs?: number;
      allowAllAvatarsInDev?: boolean;
      validateAnswer?: typeof validateAnswerWithAI;
      getDynamicAliasesForTopic?: (
        topicId: string
      ) => ReadonlyMap<string, readonly string[]> | undefined;
      onQuestionAnalytics?: (event: RecordQuestionOutcomeInput) => void;
      onPlayerQuestion?: (event: RecordPlayerQuestionInput) => void;
      onAiBankQuestionExposed?: (info: {
        eventId: string;
        question: TowerQuestion;
      }) => void;
      generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
      aiQuestionBankIndex?: AiQuestionBankIndex;
      onAiBankQuestionServed?: (info: { topicId: string; questionKey: string }) => void;
      persistenceHooks?: RoomPersistenceHooks;
    } = {}
  ) {
    this.options = options;
    this.gcInterval = setInterval(() => this.cleanupIdleRooms(), 5 * 60 * 1000);
    if (typeof this.gcInterval.unref === 'function') {
      this.gcInterval.unref();
    }
  }

  public dispose(): void {
    clearInterval(this.gcInterval);
    if (this.directoryFlushTimer) {
      clearTimeout(this.directoryFlushTimer);
      this.directoryFlushTimer = null;
    }
    this.directorySubscribers.clear();
    this.pendingDirectoryModes.clear();
    this.lastDirectoryPayloadByMode.clear();
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
      room.versusEngine?.dispose();
      room.versusEngine = null;
      if (room.tournamentReleaseTimer) {
        clearTimeout(room.tournamentReleaseTimer);
        room.tournamentReleaseTimer = null;
      }
      room.towerRushEngine?.dispose();
      room.towerRushEngine = null;
      room.captainOtakuEngine?.closeMatch();
      room.captainOtakuEngine = null;
    }
    this.rooms.clear();
    this.tournamentMatchRooms.clear();
    this.socketMembership.clear();
    this.quickMatchQueue.length = 0;
  }

  private emitPlayerQuestionSafe(event: RecordPlayerQuestionInput): void {
    if (!this.options.onPlayerQuestion) return;
    try {
      this.options.onPlayerQuestion(event);
    } catch {
      // Analytics must never interrupt room gameplay
    }
  }

  private emitQuestionAnalyticsSafe(event: RecordQuestionOutcomeInput): void {
    if (!this.options.onQuestionAnalytics) return;
    try {
      this.options.onQuestionAnalytics(event);
    } catch {
      // Analytics must never interrupt room gameplay
    }
  }

  public getActiveRoomCount(): number {
    return this.rooms.size;
  }

  /**
   * Proyección segura e inmutable de salas públicas disponibles para el futuro directorio.
   * Excluye estrictamente salas privadas, de torneo, vacías, llenas o fuera de lobby.
   * No expone tokens, IDs de cuenta ni datos personales.
   */
  public listPublicRoomSummaries(mode?: OnlineRoomMode): PublicRoomSummaryDTO[] {
    const out: PublicRoomSummaryDTO[] = [];
    for (const room of this.rooms.values()) {
      if (room.visibility !== 'public') continue;
      if (room.tournamentContext) continue;
      if (mode && room.mode !== mode) continue;
      if (room.phase !== 'lobby') continue;
      if (room.players.length <= 0) continue;
      const maxPlayers = getMaxPlayersForMode(room.mode);
      if (room.players.length >= maxPlayers) continue;

      const summary: PublicRoomSummaryDTO = {
        code: room.code,
        mode: room.mode,
        phase: room.phase,
        playerCount: room.players.length,
        maxPlayers,
        topicMode: room.topicMode,
        selectedTopicId: room.selectedTopicId,
        selectedTowerId: room.selectedTowerId,
        poolFilter: room.poolFilter,
        ...(room.mode === 'tower-rush' ? { towerFloors: room.towerFloors } : {}),
        ...(room.mode === 'survival' ? { initialLives: room.initialLives } : {}),
        ...(room.mode === 'capitan-otaku'
          ? {
              captainWinMode: room.captainWinMode,
              captainRounds: room.captainRounds,
              captainTargetScore: room.captainTargetScore,
              captainTurnSeconds: room.captainTurnSeconds,
            }
          : {}),
      };
      out.push(Object.freeze(summary));
    }
    return out;
  }

  /**
   * Suscribe una conexión WebSocket al directorio público de un modo y envía snapshot inicial inmediato.
   * No afecta salas privadas ni requiere tablas SQL.
   */
  public subscribeDirectory(
    mode: OnlineRoomMode,
    socket: RoomSocketLike
  ): PublicRoomSummaryDTO[] {
    let subs = this.directorySubscribers.get(mode);
    if (!subs) {
      subs = new Set<RoomSocketLike>();
      this.directorySubscribers.set(mode, subs);
    }
    subs.add(socket);

    const rooms = this.listPublicRoomSummaries(mode);
    this.lastDirectoryPayloadByMode.set(mode, JSON.stringify(rooms));
    this.send(socket, {
      type: 'directory:snapshot',
      mode,
      rooms,
      serverNow: Date.now(),
    });
    return rooms;
  }

  /**
   * Cancela la suscripción al directorio para un modo concreto o para todos los modos.
   * Idempotente: repetir la cancelación no produce errores.
   */
  public unsubscribeDirectory(
    socket: RoomSocketLike,
    mode?: OnlineRoomMode
  ): void {
    if (mode !== undefined) {
      const subs = this.directorySubscribers.get(mode);
      if (!subs) return;
      subs.delete(socket);
      if (subs.size === 0) {
        this.directorySubscribers.delete(mode);
        this.lastDirectoryPayloadByMode.delete(mode);
        this.pendingDirectoryModes.delete(mode);
      }
      return;
    }

    for (const [m, subs] of this.directorySubscribers.entries()) {
      subs.delete(socket);
      if (subs.size === 0) {
        this.directorySubscribers.delete(m);
        this.lastDirectoryPayloadByMode.delete(m);
        this.pendingDirectoryModes.delete(m);
      }
    }
  }

  /**
   * Notifica cambios potenciales en el directorio público de un modo.
   * - Salas privadas retornan de inmediato (cero fugas, cero trabajo).
   * - Modos sin suscriptores retornan de inmediato.
   * - Un único timer compartido agrupa ráfagas y evita emitir snapshots idénticos.
   */
  private notifyDirectoryChange(mode: OnlineRoomMode, isPublicRoom: boolean): void {
    if (!isPublicRoom) return;
    const subs = this.directorySubscribers.get(mode);
    if (!subs || subs.size === 0) return;

    this.pendingDirectoryModes.add(mode);
    if (this.directoryFlushTimer) return;

    const flushMs = this.options.directoryFlushMs ?? 120;
    this.directoryFlushTimer = setTimeout(() => {
      this.directoryFlushTimer = null;
      this.flushDirectoryUpdates();
    }, flushMs);
    if (typeof this.directoryFlushTimer.unref === 'function') {
      this.directoryFlushTimer.unref();
    }
  }

  /**
   * Envía actualizaciones agrupadas (`directory:updated`) solo si el listado proyectado cambió.
   * También limpia sockets desconectados durante el barrido.
   */
  private flushDirectoryUpdates(): void {
    if (this.pendingDirectoryModes.size === 0) return;
    const modes = Array.from(this.pendingDirectoryModes);
    this.pendingDirectoryModes.clear();

    const serverNow = Date.now();
    for (const mode of modes) {
      const subs = this.directorySubscribers.get(mode);
      if (!subs || subs.size === 0) {
        this.lastDirectoryPayloadByMode.delete(mode);
        continue;
      }

      const rooms = this.listPublicRoomSummaries(mode);
      const serialized = JSON.stringify(rooms);
      if (this.lastDirectoryPayloadByMode.get(mode) === serialized) {
        continue;
      }
      this.lastDirectoryPayloadByMode.set(mode, serialized);

      for (const socket of Array.from(subs)) {
        if (socket.readyState !== 1) {
          subs.delete(socket);
          continue;
        }
        this.send(socket, {
          type: 'directory:updated',
          mode,
          rooms,
          serverNow,
        });
      }

      if (subs.size === 0) {
        this.directorySubscribers.delete(mode);
        this.lastDirectoryPayloadByMode.delete(mode);
      }
    }
  }

  private getRoomQuickMatchKey(room: InternalRoom): string {
    return buildQuickMatchCompatibilityKey({
      mode: room.mode,
      maxPlayers: getMaxPlayersForMode(room.mode),
      topicMode: room.topicMode,
      selectedTopicId: room.selectedTopicId,
      poolFilter: room.poolFilter,
      towerFloors: room.towerFloors,
      initialLives: room.initialLives,
      captainWinMode: room.captainWinMode,
      captainRounds: room.captainRounds,
      captainTargetScore: room.captainTargetScore,
      captainTurnSeconds: room.captainTurnSeconds,
    });
  }

  public getQuickMatchQueueCount(mode?: OnlineRoomMode): number {
    if (!mode) return this.quickMatchQueue.length;
    return this.quickMatchQueue.filter((e) => e.mode === mode).length;
  }

  public cancelQuickMatch(
    socket: RoomSocketLike,
    options: { silent?: boolean } = {}
  ): boolean {
    const idx = this.quickMatchQueue.findIndex((e) => e.socket === socket);
    if (idx < 0) return false;
    const [removed] = this.quickMatchQueue.splice(idx, 1);
    if (!options.silent) {
      this.send(socket, {
        type: 'quickmatch:status',
        status: 'cancelled',
        mode: removed.mode,
      });
    }
    return true;
  }

  public requestQuickMatch(
    params: {
      mode: OnlineRoomMode;
      playerName: string;
      avatarId?: string;
      accountPlayerId?: string | null;
      accountUsername?: string | null;
      needsUsernameSetup?: boolean;
      unlockedAvatarIds?: string[];
    },
    socket: RoomSocketLike
  ):
    | { status: 'matched'; code: string; mode: OnlineRoomMode; source: 'existing_room' | 'queue_pair' }
    | { status: 'searching'; mode: OnlineRoomMode; key: string }
    | { status: 'error'; code: string; message: string } {
    if (params.accountPlayerId && params.needsUsernameSetup) {
      const msg = 'Debes configurar tu nombre de usuario permanente antes de buscar partida.';
      this.send(socket, { type: 'room:error', code: 'USERNAME_SETUP_REQUIRED', message: msg });
      return { status: 'error', code: 'USERNAME_SETUP_REQUIRED', message: msg };
    }

    if (this.socketMembership.has(socket)) {
      const msg = 'Ya estás dentro de una sala.';
      this.send(socket, { type: 'room:error', code: 'ALREADY_IN_ROOM', message: msg });
      return { status: 'error', code: 'ALREADY_IN_ROOM', message: msg };
    }

    for (let i = this.quickMatchQueue.length - 1; i >= 0; i--) {
      if (this.quickMatchQueue[i].socket.readyState !== 1) {
        this.quickMatchQueue.splice(i, 1);
      }
    }

    const defaults = getDefaultQuickMatchConfig(params.mode);
    const key = buildQuickMatchCompatibilityKey(defaults);

    // 1. Buscar sala pública abierta y estrictamente compatible (atómico en el mismo turno)
    for (const room of this.rooms.values()) {
      if (room.visibility !== 'public') continue;
      if (room.tournamentContext) continue;
      if (room.phase !== 'lobby') continue;
      if (room.mode !== params.mode) continue;
      if (room.players.length <= 0) continue;
      const maxPlayers = getMaxPlayersForMode(room.mode);
      if (room.players.length >= maxPlayers) continue;
      if (this.getRoomQuickMatchKey(room) !== key) continue;
      if (room.players.some((p) => p.socket === socket)) continue;
      if (
        params.accountPlayerId &&
        room.players.some((p) => p.accountPlayerId === params.accountPlayerId)
      ) {
        continue;
      }

      const joined = this.joinRoom(
        {
          code: room.code,
          playerName: params.playerName,
          avatarId: params.avatarId,
          accountPlayerId: params.accountPlayerId,
          accountUsername: params.accountUsername,
          needsUsernameSetup: params.needsUsernameSetup,
          unlockedAvatarIds: params.unlockedAvatarIds,
        },
        socket
      );
      if (joined) {
        this.cancelQuickMatch(socket, { silent: true });
        this.send(socket, {
          type: 'quickmatch:status',
          status: 'matched',
          mode: params.mode,
          code: room.code,
        });
        return {
          status: 'matched',
          code: room.code,
          mode: params.mode,
          source: 'existing_room',
        };
      }
    }

    // 2. Deduplicar solicitud existente por socket o cuenta
    const existingIdx = this.quickMatchQueue.findIndex(
      (e) =>
        e.socket === socket ||
        (Boolean(params.accountPlayerId) && e.accountPlayerId === params.accountPlayerId)
    );
    if (existingIdx >= 0) {
      const existing = this.quickMatchQueue[existingIdx];
      if (existing.key === key && existing.socket === socket) {
        this.send(socket, {
          type: 'quickmatch:status',
          status: 'searching',
          mode: params.mode,
        });
        return { status: 'searching', mode: params.mode, key };
      }
      this.quickMatchQueue.splice(existingIdx, 1);
    }

    // 3. Emparejar con jugador compatible en la cola FIFO
    const partnerIdx = this.quickMatchQueue.findIndex(
      (e) =>
        e.key === key &&
        e.socket !== socket &&
        e.socket.readyState === 1 &&
        !this.socketMembership.has(e.socket) &&
        (!params.accountPlayerId || e.accountPlayerId !== params.accountPlayerId)
    );

    if (partnerIdx >= 0) {
      const [partner] = this.quickMatchQueue.splice(partnerIdx, 1);
      const created = this.createRoom(
        {
          mode: defaults.mode,
          visibility: 'public',
          playerName: partner.playerName,
          avatarId: partner.avatarId,
          topicMode: defaults.topicMode,
          poolFilter: defaults.poolFilter,
          towerFloors: defaults.towerFloors,
          initialLives: defaults.initialLives,
          captainWinMode: defaults.captainWinMode,
          captainRounds: defaults.captainRounds,
          accountPlayerId: partner.accountPlayerId,
          accountUsername: partner.accountUsername,
          needsUsernameSetup: partner.needsUsernameSetup,
          unlockedAvatarIds: partner.unlockedAvatarIds,
          suppressDrainQuickMatch: true,
        },
        partner.socket
      );
      if (created) {
        const joined = this.joinRoom(
          {
            code: created.code,
            playerName: params.playerName,
            avatarId: params.avatarId,
            accountPlayerId: params.accountPlayerId,
            accountUsername: params.accountUsername,
            needsUsernameSetup: params.needsUsernameSetup,
            unlockedAvatarIds: params.unlockedAvatarIds,
          },
          socket
        );
        if (joined) {
          this.send(partner.socket, {
            type: 'quickmatch:status',
            status: 'matched',
            mode: params.mode,
            code: created.code,
          });
          this.send(socket, {
            type: 'quickmatch:status',
            status: 'matched',
            mode: params.mode,
            code: created.code,
          });
          return {
            status: 'matched',
            code: created.code,
            mode: params.mode,
            source: 'queue_pair',
          };
        }
      }
      if (partner.socket.readyState === 1 && !this.socketMembership.has(partner.socket)) {
        this.quickMatchQueue.unshift(partner);
      }
    }

    // 4. Encolar solicitud
    this.quickMatchQueue.push({
      id: `qm_${crypto.randomBytes(6).toString('hex')}`,
      key,
      mode: params.mode,
      socket,
      playerName: params.playerName,
      avatarId: params.avatarId,
      accountPlayerId: params.accountPlayerId ?? null,
      accountUsername: params.accountUsername ?? null,
      needsUsernameSetup: params.needsUsernameSetup === true,
      unlockedAvatarIds: params.unlockedAvatarIds,
      enqueuedAt: Date.now(),
    });
    this.send(socket, {
      type: 'quickmatch:status',
      status: 'searching',
      mode: params.mode,
    });
    return { status: 'searching', mode: params.mode, key };
  }

  private tryDrainQuickMatchQueueForRoom(room: InternalRoom): void {
    if (room.visibility !== 'public' || room.tournamentContext || room.phase !== 'lobby') {
      return;
    }
    const maxPlayers = getMaxPlayersForMode(room.mode);
    const key = this.getRoomQuickMatchKey(room);
    for (let i = 0; i < this.quickMatchQueue.length; i++) {
      if (room.players.length >= maxPlayers) break;
      const entry = this.quickMatchQueue[i];
      if (entry.key !== key) continue;
      if (entry.socket.readyState !== 1 || this.socketMembership.has(entry.socket)) {
        this.quickMatchQueue.splice(i, 1);
        i -= 1;
        continue;
      }
      if (
        entry.accountPlayerId &&
        room.players.some((p) => p.accountPlayerId === entry.accountPlayerId)
      ) {
        continue;
      }
      this.quickMatchQueue.splice(i, 1);
      i -= 1;
      const joined = this.joinRoom(
        {
          code: room.code,
          playerName: entry.playerName,
          avatarId: entry.avatarId,
          accountPlayerId: entry.accountPlayerId,
          accountUsername: entry.accountUsername,
          needsUsernameSetup: entry.needsUsernameSetup,
          unlockedAvatarIds: entry.unlockedAvatarIds,
        },
        entry.socket
      );
      if (joined) {
        this.send(entry.socket, {
          type: 'quickmatch:status',
          status: 'matched',
          mode: room.mode,
          code: room.code,
        });
      }
    }
  }

  public hasLiveTournamentMatch(matchId: string): boolean {
    const code = this.tournamentMatchRooms.get(matchId);
    if (!code) return false;
    const room = this.rooms.get(code);
    return Boolean(room && room.versusEngine && room.tournamentStarted);
  }

  public getTournamentRoomMeta(
    rawCode: string
  ): { tournamentId: string; matchId: string; roundNumber: number } | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room?.tournamentContext) return null;
    return {
      tournamentId: room.tournamentContext.tournamentId,
      matchId: room.tournamentContext.matchId,
      roundNumber: room.tournamentContext.roundNumber,
    };
  }

  /**
   * Idempotently reserves an isolated 2-player Versus room for a tournament match.
   * Never alters getMaxPlayersForMode() or conventional room limits.
   */
  public reserveTournamentMatchRoom(
    context: TournamentRoomContext & {
      topicId: string;
      towerId?: string | null;
    }
  ): { roomCode: string; reused: boolean } {
    const existingCode = this.tournamentMatchRooms.get(context.matchId);
    if (existingCode) {
      const existing = this.rooms.get(existingCode);
      if (existing) {
        return { roomCode: existing.code, reused: true };
      }
      this.tournamentMatchRooms.delete(context.matchId);
    }

    const topic = getTopicById(context.topicId);
    if (!topic) {
      throw new Error(`Invalid tournament topicId: "${context.topicId}".`);
    }

    const code = this.generateUniqueCode();
    const resolvedTowerId =
      context.towerId && isValidTowerId(context.towerId)
        ? context.towerId
        : getDefaultTowerIdForTopic(topic.id);

    const now = Date.now();
    const room: InternalRoom = {
      roomId: `tm_${crypto.randomBytes(8).toString('hex')}`,
      code,
      mode: 'versus',
      visibility: 'private',
      phase: 'lobby',
      hostPlayerId: '',
      players: [],
      departedPlayers: [],
      matchStartedAt: null,
      seriesMatchesPlayed: 0,
      topicMode: 'manual',
      selectedTopicId: topic.id,
      selectedTowerId: resolvedTowerId,
      towerOverriddenByHost: Boolean(context.towerId),
      towerFloors: 7,
      captainWinMode: 'rounds',
      captainRounds: CAPITAN_OTAKU_TOTAL_ROUNDS as CapitanOtakuRoundsOption,
      captainTargetScore: CAPITAN_OTAKU_DEFAULT_TARGET_SCORE,
      captainTurnSeconds: 15,
      poolFilter: 'all',
      initialLives: 3,
      roundNumber: 0,
      currentTopicId: topic.id,
      currentTopicName: topic.name,
      activePlayerId: null,
      activeFloorNumber: 1,
      questionQueue: [],
      currentQuestion: null,
      usedAnswers: [],
      publicUsedAnswers: [],
      floors: [],
      playedTopicIds: [topic.id],
      towerHistory: [],
      eliminationCount: 0,
      turnEndsAt: null,
      remainingMsWhileValidating: null,
      introEndsAt: null,
      introSource: 'manual',
      isValidating: false,
      isTransitioning: false,
      ascendingLevel: null,
      feedback: null,
      feedbackCounter: 0,
      roulette: null,
      result: null,
      chatMessages: [],
      versusEngine: null,
      towerRushEngine: null,
      captainOtakuEngine: null,
      captainQuestionSources: new Map(),
      captainTurnTimer: null,
      captainRevealTimer: null,
      captainRevealTimerGeneration: null,
      captainPersistedRevealGenerations: new Set(),
      captainOpChain: Promise.resolve(),
      captainMatchPersisted: false,
      tournamentContext: {
        tournamentId: context.tournamentId,
        matchId: context.matchId,
        roundNumber: context.roundNumber,
        allowedPlayerIds: [...context.allowedPlayerIds] as [string, string],
        preloadedQuestions: context.preloadedQuestions.map((q) => structuredClone(q)),
        roundSeed: context.roundSeed,
        onMatchFinished: context.onMatchFinished,
      },
      tournamentStarted: false,
      tournamentReleaseTimer: null,
      prepareSeq: 0,
      lastActivityAt: now,
      turnTimer: null,
      phaseTimer: null,
      prefetchingFloor: null,
      recentPromptsByTopic: new Map(),
    };

    this.rooms.set(code, room);
    this.tournamentMatchRooms.set(context.matchId, code);
    return { roomCode: code, reused: false };
  }

  /**
   * Starts multiple tournament Versus rooms simultaneously using the same logical startAtMs.
   * Idempotent per matchId; never fails the entire batch if one room cannot start.
   */
  public startTournamentMatchesSimultaneously(
    params: ReadonlyArray<{
      readonly tournamentId: string;
      readonly matchId: string;
      readonly roomCode: string;
      readonly startAtMs: number;
    }>
  ): { failedMatchIds: string[] } {
    const failedMatchIds: string[] = [];
    for (const item of params) {
      const room = this.rooms.get(item.roomCode);
      if (
        !room ||
        !room.tournamentContext ||
        room.tournamentContext.matchId !== item.matchId ||
        room.players.length < 2
      ) {
        failedMatchIds.push(item.matchId);
        continue;
      }
      if (room.tournamentStarted) {
        continue;
      }
      const topic = getTopicById(room.selectedTopicId ?? '');
      if (!topic) {
        failedMatchIds.push(item.matchId);
        continue;
      }
      if (!room.hostPlayerId && room.players[0]) {
        room.hostPlayerId = room.players[0].id;
        room.players[0].isHost = true;
      }
      this.startVersusEngineMatch(room, topic, 'manual');
      if (!room.versusEngine) {
        failedMatchIds.push(item.matchId);
        continue;
      }
      room.tournamentStarted = true;
      room.matchStartedAt = item.startAtMs;
      room.lastActivityAt = Date.now();
    }
    return { failedMatchIds };
  }

  /**
   * Releases a finished tournament match room after preserving VersusPodiumView
   * for a grace period (default 15s). Never modifies tournament subscriptions.
   */
  public releaseTournamentMatchRoom(
    params: {
      tournamentId: string;
      matchId: string;
      roomCode: string | null;
      graceMs?: number;
    }
  ): void {
    const code = params.roomCode ?? this.tournamentMatchRooms.get(params.matchId) ?? null;
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) {
      this.tournamentMatchRooms.delete(params.matchId);
      return;
    }
    if (room.tournamentReleaseTimer) return;

    const graceMs = Math.max(0, params.graceMs ?? 15_000);
    const cleanup = () => {
      room.tournamentReleaseTimer = null;
      room.versusEngine?.dispose();
      room.versusEngine = null;
      this.clearRoomTimers(room);
      for (const p of room.players) {
        if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
        if (p.socket) {
          const mem = this.socketMembership.get(p.socket);
          if (mem && mem.code === code) {
            this.socketMembership.delete(p.socket);
          }
        }
      }
      this.rooms.delete(code);
      this.tournamentMatchRooms.delete(params.matchId);
    };

    if (graceMs === 0 || room.phase !== 'finished') {
      cleanup();
    } else {
      room.tournamentReleaseTimer = setTimeout(cleanup, graceMs);
      if (typeof room.tournamentReleaseTimer.unref === 'function') {
        room.tournamentReleaseTimer.unref();
      }
    }
  }

  public isSocketInRoom(socket: RoomSocketLike): boolean {
    return this.socketMembership.has(socket);
  }

  public getRoomPreview(rawCode: string): OnlineRoomPreview {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      return { exists: false, code };
    }
    const room = this.rooms.get(code);
    if (!room) {
      return { exists: false, code };
    }
    const maxPlayers = room.tournamentContext ? 2 : getMaxPlayersForMode(room.mode);
    const host = room.players.find((p) => p.id === room.hostPlayerId);
    return {
      exists: true,
      code: room.code,
      mode: room.mode,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers,
      hostName: host?.name ?? 'Anfitrión',
      canJoin: room.phase === 'lobby' && room.players.length < maxPlayers,
    };
  }

  public createRoom(
    params: {
      mode: OnlineRoomMode;
      visibility?: RoomVisibility;
      playerName: string;
      avatarId?: string;
      topicMode?: OnlineTopicSelectionMode;
      selectedTopicId?: string;
      selectedTowerId?: TowerId;
      towerFloors?: TowerRushTowerFloors;
      captainWinMode?: CapitanOtakuWinMode;
      captainRounds?: CapitanOtakuRoundsOption;
      captainTargetScore?: CapitanOtakuTargetScoreOption;
      captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
      poolFilter?: RoulettePoolFilter;
      initialLives?: number;
      accountPlayerId?: string | null;
      accountUsername?: string | null;
      needsUsernameSetup?: boolean;
      unlockedAvatarIds?: string[];
      suppressDrainQuickMatch?: boolean;
    },
    socket: RoomSocketLike
  ): { code: string; playerId: string; playerToken: string; state: OnlineRoomState } | null {
    this.detachSocketIfNeeded(socket);

    if (params.accountPlayerId && params.needsUsernameSetup) {
      this.send(socket, {
        type: 'room:error',
        code: 'USERNAME_SETUP_REQUIRED',
        message: 'Debes configurar tu nombre de usuario permanente antes de crear una sala.',
      });
      return null;
    }

    if (this.rooms.size >= MAX_ACTIVE_ROOMS) {
      this.cleanupIdleRooms();
      if (this.rooms.size >= MAX_ACTIVE_ROOMS) {
        this.send(socket, {
          type: 'room:error',
          message: 'El servidor tiene demasiadas salas activas ahora mismo. Intenta en un minuto.',
        });
        return null;
      }
    }

    const mode: OnlineRoomMode =
      params.mode === 'survival'
        ? 'survival'
        : params.mode === 'tower-rush'
          ? 'tower-rush'
          : params.mode === 'capitan-otaku'
            ? 'capitan-otaku'
            : 'versus';
    const visibility: RoomVisibility =
      params.visibility === 'public' ? 'public' : 'private';
    const topicMode: OnlineTopicSelectionMode =
      params.topicMode === 'manual' && (mode === 'versus' || mode === 'tower-rush')
        ? 'manual'
        : 'roulette';
    const towerFloors: TowerRushTowerFloors = params.towerFloors === 10 ? 10 : 7;
    const captainWinMode: CapitanOtakuWinMode =
      params.captainWinMode === 'points' ? 'points' : 'rounds';
    const captainRounds: CapitanOtakuRoundsOption =
      typeof params.captainRounds === 'number' &&
      Number.isInteger(params.captainRounds) &&
      params.captainRounds >= CAPITAN_OTAKU_MIN_ROUNDS &&
      params.captainRounds <= CAPITAN_OTAKU_MAX_ROUNDS
        ? (params.captainRounds as CapitanOtakuRoundsOption)
        : (CAPITAN_OTAKU_TOTAL_ROUNDS as CapitanOtakuRoundsOption);
    const captainTargetScore: CapitanOtakuTargetScoreOption =
      params.captainTargetScore === 15 ||
      params.captainTargetScore === 20 ||
      params.captainTargetScore === 25 ||
      params.captainTargetScore === 30
        ? params.captainTargetScore
        : CAPITAN_OTAKU_DEFAULT_TARGET_SCORE;
    const captainTurnSeconds: CapitanOtakuTurnSecondsOption =
      params.captainTurnSeconds === 15 ||
      params.captainTurnSeconds === 20 ||
      params.captainTurnSeconds === 25 ||
      params.captainTurnSeconds === 30
        ? params.captainTurnSeconds
        : 15;
    const validTopic =
      params.selectedTopicId && getTopicById(params.selectedTopicId)
        ? params.selectedTopicId
        : 'naruto';
    const hasExplicitTower =
      params.selectedTowerId !== undefined && isValidTowerId(params.selectedTowerId);
    const initialTowerId: TowerId = hasExplicitTower
      ? (params.selectedTowerId as TowerId)
      : topicMode === 'manual'
        ? getDefaultTowerIdForTopic(validTopic)
        : DEFAULT_GENERAL_TOWER_ID;
    const poolFilter: RoulettePoolFilter =
      params.poolFilter === 'franchise' || params.poolFilter === 'category'
        ? params.poolFilter
        : 'all';
    const initialLives =
      typeof params.initialLives === 'number' && Number.isFinite(params.initialLives)
        ? Math.max(1, Math.min(5, Math.floor(params.initialLives)))
        : 3;

    const code = this.generateUniqueCode();
    const hostId = `p_${crypto.randomBytes(6).toString('hex')}`;
    const hostToken = crypto.randomBytes(16).toString('hex');
    const hostName =
      params.accountPlayerId && params.accountUsername
        ? sanitizePlayerName(params.accountUsername, 'Jugador 1', 24)
        : sanitizePlayerName(params.playerName, 'Jugador 1', 18);
    const unlockedAvatarIds = params.unlockedAvatarIds ?? [DEFAULT_AVATAR_ID];
    const resolvedAvatarId = resolveAuthorizedAvatar(
      params.avatarId,
      params.accountPlayerId ?? null,
      unlockedAvatarIds,
      this.options.allowAllAvatarsInDev === true
    );

    const hostPlayer: InternalPlayer = {
      id: hostId,
      slot: 0,
      name: hostName,
      avatarId: resolvedAvatarId,
      isHost: true,
      connected: true,
      team: undefined,
      lives: initialLives,
      maxLives: initialLives,
      eliminated: false,
      eliminatedAtOrder: null,
      floorsCleared: 0,
      score: 0,
      fastestSeconds: null,
      towersSurvived: 0,
      wins: 0,
      token: hostToken,
      accountPlayerId: params.accountPlayerId ?? null,
      unlockedAvatarIds,
      correctAnswers: 0,
      wrongAttempts: 0,
      currentStreak: 0,
      bestStreak: 0,
      outcomeStatus: 'completed',
      socket,
      disconnectTimer: null,
    };

    const room: InternalRoom = {
      roomId: crypto.randomUUID(),
      code,
      mode,
      visibility,
      phase: 'lobby',
      hostPlayerId: hostId,
      topicMode,
      selectedTopicId: validTopic,
      selectedTowerId: initialTowerId,
      towerOverriddenByHost: hasExplicitTower,
      towerFloors,
      captainWinMode,
      captainRounds,
      captainTargetScore,
      captainTurnSeconds,
      poolFilter,
      initialLives,
      roundNumber: 0,
      seriesMatchesPlayed: 0,
      matchStartedAt: null,
      players: [hostPlayer],
      departedPlayers: [],
      activePlayerId: null,
      activeFloorNumber: 1,
      currentTopicId: null,
      currentTopicName: null,
      questionQueue: [],
      currentQuestion: null,
      usedAnswers: [],
      publicUsedAnswers: [],
      floors: [],
      playedTopicIds: [],
      towerHistory: [],
      eliminationCount: 0,
      turnEndsAt: null,
      remainingMsWhileValidating: null,
      introEndsAt: null,
      introSource: null,
      isValidating: false,
      isTransitioning: false,
      ascendingLevel: null,
      feedback: null,
      feedbackCounter: 0,
      roulette: null,
      result: null,
      chatMessages: [],
      versusEngine: null,
      towerRushEngine: null,
      captainOtakuEngine: null,
      captainQuestionSources: new Map(),
      captainTurnTimer: null,
      captainRevealTimer: null,
      captainRevealTimerGeneration: null,
      captainPersistedRevealGenerations: new Set(),
      captainOpChain: Promise.resolve(),
      captainMatchPersisted: false,
      prepareSeq: 0,
      lastActivityAt: Date.now(),
      turnTimer: null,
      phaseTimer: null,
      prefetchingFloor: null,
      recentPromptsByTopic: new Map(),
    };

    this.rooms.set(code, room);
    this.socketMembership.set(socket, { code, playerId: hostId });
    this.notifyDirectoryChange(room.mode, room.visibility === 'public');

    const publicState = this.serializeRoom(room);
    this.send(socket, {
      type: 'room:joined',
      code,
      playerId: hostId,
      playerToken: hostToken,
      state: publicState,
    });
    this.emitSnapshot(room);
    if (!params.suppressDrainQuickMatch) {
      this.tryDrainQuickMatchQueueForRoom(room);
    }
    return { code, playerId: hostId, playerToken: hostToken, state: publicState };
  }

  public joinRoom(
    params: {
      code: string;
      playerName: string;
      avatarId?: string;
      accountPlayerId?: string | null;
      accountUsername?: string | null;
      needsUsernameSetup?: boolean;
      unlockedAvatarIds?: string[];
    },
    socket: RoomSocketLike
  ): { code: string; playerId: string; playerToken: string; state: OnlineRoomState } | null {
    this.detachSocketIfNeeded(socket);

    if (params.accountPlayerId && params.needsUsernameSetup) {
      this.send(socket, {
        type: 'room:error',
        code: 'USERNAME_SETUP_REQUIRED',
        message: 'Debes configurar tu nombre de usuario permanente antes de unirte a una sala.',
      });
      return null;
    }

    const code = normalizeRoomCode(params.code);
    if (!isValidRoomCode(code)) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_CODE',
        message: 'El código de sala debe tener 6 caracteres válidos.',
      });
      return null;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.send(socket, {
        type: 'room:error',
        code: 'NOT_FOUND',
        message: 'No se encontró ninguna sala con ese código o ya expiró.',
      });
      return null;
    }

    if (room.tournamentContext) {
      if (
        !params.accountPlayerId ||
        !room.tournamentContext.allowedPlayerIds.includes(params.accountPlayerId)
      ) {
        this.send(socket, {
          type: 'room:error',
          code: 'FORBIDDEN',
          message: 'No tienes permiso para entrar en esta mesa del torneo.',
        });
        return null;
      }
      const existingTournamentPlayer = room.players.find(
        (p) => p.accountPlayerId === params.accountPlayerId
      );
      if (existingTournamentPlayer) {
        this.rejoinRoom(
          {
            code: room.code,
            playerId: existingTournamentPlayer.id,
            playerToken: existingTournamentPlayer.token,
          },
          socket
        );
        return {
          code: room.code,
          playerId: existingTournamentPlayer.id,
          playerToken: existingTournamentPlayer.token,
          state: this.serializeRoom(room, existingTournamentPlayer.id),
        };
      }
      if (room.players.length >= 2) {
        this.send(socket, {
          type: 'room:error',
          code: 'ROOM_FULL',
          message: 'Esta mesa del torneo ya tiene a sus 2 participantes.',
        });
        return null;
      }
    }

    if (room.phase !== 'lobby') {
      this.send(socket, {
        type: 'room:error',
        code: 'MATCH_IN_PROGRESS',
        message: 'Esta sala ya está en partida. Espera a que vuelvan al lobby.',
      });
      return null;
    }

    const maxPlayers = room.tournamentContext ? 2 : getMaxPlayersForMode(room.mode);
    if (room.players.length >= maxPlayers) {
      this.send(socket, {
        type: 'room:error',
        code: 'ROOM_FULL',
        message: `La sala está llena (${maxPlayers}/${maxPlayers} jugadores).`,
      });
      return null;
    }

    const nextSlot = this.findFreeSlot(room);
    const playerId = `p_${crypto.randomBytes(6).toString('hex')}`;
    const playerToken = crypto.randomBytes(16).toString('hex');
    const defaultName = `Jugador ${nextSlot + 1}`;
    const playerName =
      params.accountPlayerId && params.accountUsername
        ? sanitizePlayerName(params.accountUsername, defaultName, 24)
        : sanitizePlayerName(params.playerName, defaultName, 18);
    const unlockedAvatarIds = params.unlockedAvatarIds ?? [DEFAULT_AVATAR_ID];
    const resolvedAvatarId = resolveAuthorizedAvatar(
      params.avatarId,
      params.accountPlayerId ?? null,
      unlockedAvatarIds,
      this.options.allowAllAvatarsInDev === true
    );

    const guest: InternalPlayer = {
      id: playerId,
      slot: nextSlot,
      name: playerName,
      avatarId: resolvedAvatarId,
      isHost: false,
      connected: true,
      team: undefined,
      lives: room.initialLives,
      maxLives: room.initialLives,
      eliminated: false,
      eliminatedAtOrder: null,
      floorsCleared: 0,
      score: 0,
      fastestSeconds: null,
      towersSurvived: 0,
      wins: 0,
      token: playerToken,
      accountPlayerId: params.accountPlayerId ?? null,
      unlockedAvatarIds,
      correctAnswers: 0,
      wrongAttempts: 0,
      currentStreak: 0,
      bestStreak: 0,
      outcomeStatus: 'completed',
      socket,
      disconnectTimer: null,
    };

    room.players.push(guest);
    room.players.sort((a, b) => a.slot - b.slot);
    room.lastActivityAt = Date.now();
    this.socketMembership.set(socket, { code: room.code, playerId });
    this.notifyDirectoryChange(room.mode, room.visibility === 'public');

    const publicState = this.serializeRoom(room);
    this.send(socket, {
      type: 'room:joined',
      code: room.code,
      playerId,
      playerToken,
      state: publicState,
    });
    if (room.chatMessages.length > 0) {
      this.send(socket, {
        type: 'room:chat-history',
        messages: [...room.chatMessages],
      });
    }
    this.broadcastState(room, playerId);
    this.emitSnapshot(room);
    return { code: room.code, playerId, playerToken, state: publicState };
  }

  public rejoinRoom(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      accountPlayerId?: string | null;
    },
    socket: RoomSocketLike
  ): boolean {
    const code = normalizeRoomCode(params.code);
    const room = this.rooms.get(code);
    if (!room) {
      this.send(socket, {
        type: 'room:error',
        code: 'NOT_FOUND',
        message: 'La sala ya no existe.',
      });
      return false;
    }

    const player = room.players.find((p) => p.id === params.playerId);
    if (
      !player ||
      !safeTokenEquals(player.token, params.playerToken) ||
      (room.mode === 'versus' && room.versusEngine?.hasPlayerLeftSpectator(player.id)) ||
      (room.mode === 'tower-rush' &&
        room.towerRushEngine?.getPlayers().find((p) => p.id === player.id)?.status === 'left')
    ) {
      this.send(socket, {
        type: 'room:error',
        code: 'UNAUTHORIZED',
        message: 'No se pudo verificar tu sesión en esta sala.',
      });
      return false;
    }

    if (room.tournamentContext) {
      if (
        !player.accountPlayerId ||
        !room.tournamentContext.allowedPlayerIds.includes(player.accountPlayerId) ||
        (params.accountPlayerId !== undefined &&
          params.accountPlayerId !== player.accountPlayerId)
      ) {
        this.send(socket, {
          type: 'room:error',
          code: 'FORBIDDEN',
          message: 'No tienes permiso para reconectarte a esta mesa del torneo.',
        });
        return false;
      }
    }

    // If this socket is currently attached to another room/player, detach cleanly first
    const existingMembership = this.socketMembership.get(socket);
    if (
      existingMembership &&
      (existingMembership.code !== room.code ||
        existingMembership.playerId !== player.id)
    ) {
      this.detachSocketIfNeeded(socket);
    }

    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
    if (player.socket && player.socket !== socket) {
      const staleSocket = player.socket;
      this.socketMembership.delete(staleSocket);
      try {
        staleSocket.close?.(4001, 'Session resumed elsewhere');
      } catch {
        // ignore close failure on already-dead socket
      }
    }

    player.connected = true;
    const handledByVersusEngine = Boolean(room.mode === 'versus' && room.versusEngine);
    const handledByTowerRushEngine = Boolean(
      room.mode === 'tower-rush' && room.towerRushEngine
    );
    const handledByCaptainEngine = Boolean(
      room.mode === 'capitan-otaku' && room.captainOtakuEngine
    );
    if (handledByVersusEngine) {
      // Update engine before attaching socket so the engine's onStateChanged()
      // broadcasts to peers without sending room:state before room:joined to the rejoining socket.
      room.versusEngine!.setPlayerConnection(player.id, true);
    } else if (handledByTowerRushEngine) {
      room.towerRushEngine!.setPlayerConnection(player.id, true);
    } else if (handledByCaptainEngine) {
      room.captainOtakuEngine!.setPlayerConnection(player.id, true);
    }
    player.socket = socket;
    room.lastActivityAt = Date.now();
    this.socketMembership.set(socket, { code: room.code, playerId: player.id });

    const publicState = this.serializeRoom(room, player.id);
    this.send(socket, {
      type: 'room:joined',
      code: room.code,
      playerId: player.id,
      playerToken: player.token,
      state: publicState,
    });
    if (room.chatMessages.length > 0) {
      this.send(socket, {
        type: 'room:chat-history',
        messages: [...room.chatMessages],
      });
    }
    if (!handledByVersusEngine && !handledByTowerRushEngine) {
      this.broadcastState(room, player.id);
    }
    return true;
  }

  public sendChatMessage(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      text: string;
    },
    socket: RoomSocketLike
  ): void {
    const code = normalizeRoomCode(params.code);
    const room = this.rooms.get(code);
    if (!room) {
      this.send(socket, {
        type: 'room:error',
        code: 'NOT_FOUND',
        message: 'La sala no existe o ya expiró.',
      });
      return;
    }
    const player = room.players.find((p) => p.id === params.playerId);
    if (!player || !safeTokenEquals(player.token, params.playerToken)) {
      this.send(socket, {
        type: 'room:error',
        code: 'UNAUTHORIZED',
        message: 'Sesión de sala inválida.',
      });
      return;
    }
    const cleaned =
      typeof params.text === 'string'
        ? params.text.replace(/[\u0000-\u001F\u007F]/g, '').trim()
        : '';
    if (cleaned.length < 1 || cleaned.length > 200) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MESSAGE',
        message: 'El mensaje debe tener entre 1 y 200 caracteres.',
      });
      return;
    }

    const message: OnlineRoomChatMessage = {
      id: crypto.randomUUID(),
      playerId: player.id,
      playerName: player.name,
      avatarId: player.avatarId,
      text: cleaned,
      createdAt: Date.now(),
    };
    const MAX_ROOM_CHAT_MESSAGES = 50;
    room.chatMessages.push(message);
    if (room.chatMessages.length > MAX_ROOM_CHAT_MESSAGES) {
      room.chatMessages.splice(0, room.chatMessages.length - MAX_ROOM_CHAT_MESSAGES);
    }
    room.lastActivityAt = message.createdAt;

    for (const member of room.players) {
      if (member.socket && member.socket.readyState === WS_OPEN_STATE) {
        this.send(member.socket, {
          type: 'room:chat-message',
          message,
        });
      }
    }
  }

  public updateSettings(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      mode?: OnlineRoomMode;
      topicMode?: OnlineTopicSelectionMode;
      selectedTopicId?: string;
      selectedTowerId?: TowerId;
      towerFloors?: TowerRushTowerFloors;
      captainWinMode?: CapitanOtakuWinMode;
      captainRounds?: CapitanOtakuRoundsOption;
      captainTargetScore?: CapitanOtakuTargetScoreOption;
      captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
      poolFilter?: RoulettePoolFilter;
      initialLives?: number;
    },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;
    const previousMode = room.mode;

    if (!player.isHost) {
      this.send(socket, {
        type: 'room:error',
        code: 'HOST_ONLY',
        message: 'Solo el anfitrión puede cambiar los ajustes de la sala.',
      });
      return false;
    }

    if (room.phase !== 'lobby') {
      this.send(socket, {
        type: 'room:error',
        code: 'MATCH_IN_PROGRESS',
        message: 'Solo puedes cambiar ajustes antes de iniciar la partida.',
      });
      return false;
    }

    if (params.selectedTowerId !== undefined && !isValidTowerId(params.selectedTowerId)) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_TOWER_ID',
        message: 'Torre seleccionada no disponible.',
      });
      return false;
    }

    if (
      params.mode === 'versus' ||
      params.mode === 'survival' ||
      params.mode === 'tower-rush' ||
      params.mode === 'capitan-otaku'
    ) {
      room.mode = params.mode;
      this.rebalanceSlotsAndTeams(room);
      if (room.mode === 'survival' || room.mode === 'capitan-otaku') {
        room.topicMode = 'roulette';
      }
    }

    if (params.towerFloors === 7 || params.towerFloors === 10) {
      room.towerFloors = params.towerFloors;
    }

    if (params.captainWinMode === 'rounds' || params.captainWinMode === 'points') {
      room.captainWinMode = params.captainWinMode;
    }

    if (
      typeof params.captainRounds === 'number' &&
      Number.isInteger(params.captainRounds) &&
      params.captainRounds >= CAPITAN_OTAKU_MIN_ROUNDS &&
      params.captainRounds <= CAPITAN_OTAKU_MAX_ROUNDS
    ) {
      room.captainRounds = params.captainRounds as CapitanOtakuRoundsOption;
    }

    if (
      params.captainTargetScore === 15 ||
      params.captainTargetScore === 20 ||
      params.captainTargetScore === 25 ||
      params.captainTargetScore === 30
    ) {
      room.captainTargetScore = params.captainTargetScore;
    }
    if (
      params.captainTurnSeconds === 15 ||
      params.captainTurnSeconds === 20 ||
      params.captainTurnSeconds === 25 ||
      params.captainTurnSeconds === 30
    ) {
      room.captainTurnSeconds = params.captainTurnSeconds;
    }

    if (params.topicMode === 'manual' || params.topicMode === 'roulette') {
      room.topicMode = room.mode === 'survival' ? 'roulette' : params.topicMode;
      if (!room.towerOverriddenByHost && params.selectedTowerId === undefined) {
        room.selectedTowerId =
          room.topicMode === 'manual'
            ? getDefaultTowerIdForTopic(room.selectedTopicId)
            : DEFAULT_GENERAL_TOWER_ID;
      }
    }

    if (typeof params.selectedTopicId === 'string' && getTopicById(params.selectedTopicId)) {
      room.selectedTopicId = params.selectedTopicId;
      if (!room.towerOverriddenByHost && params.selectedTowerId === undefined) {
        room.selectedTowerId = getDefaultTowerIdForTopic(room.selectedTopicId);
      }
    }

    if (params.selectedTowerId !== undefined && isValidTowerId(params.selectedTowerId)) {
      room.selectedTowerId = params.selectedTowerId;
      room.towerOverriddenByHost = true;
    }

    if (
      params.poolFilter === 'all' ||
      params.poolFilter === 'franchise' ||
      params.poolFilter === 'category'
    ) {
      room.poolFilter = params.poolFilter;
    }

    if (typeof params.initialLives === 'number' && Number.isFinite(params.initialLives)) {
      room.initialLives = Math.max(1, Math.min(5, Math.floor(params.initialLives)));
      for (const p of room.players) {
        p.lives = room.initialLives;
        p.maxLives = room.initialLives;
      }
    }

    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    this.emitSnapshot(room);
    if (room.visibility === 'public') {
      if (previousMode !== room.mode) {
        this.notifyDirectoryChange(previousMode, true);
      }
      this.notifyDirectoryChange(room.mode, true);
    }
    return true;
  }

  public kickPlayer(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      targetPlayerId: string;
    },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (!player.isHost || room.phase !== 'lobby') {
      this.send(socket, {
        type: 'room:error',
        message: 'Solo el anfitrión puede expulsar jugadores en el lobby.',
      });
      return false;
    }
    if (params.targetPlayerId === player.id) return false;

    const targetIdx = room.players.findIndex((p) => p.id === params.targetPlayerId);
    if (targetIdx < 0) return false;
    const [removed] = room.players.splice(targetIdx, 1);
    if (removed.disconnectTimer) clearTimeout(removed.disconnectTimer);
    if (removed.socket) {
      this.socketMembership.delete(removed.socket);
      this.send(removed.socket, {
        type: 'room:kicked',
        reason: 'El anfitrión te retiró de la sala.',
      });
    }
    this.rebalanceSlotsAndTeams(room);
    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    this.emitSnapshot(room);
    this.notifyDirectoryChange(room.mode, room.visibility === 'public');
    return true;
  }

  public startMatch(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;
    const previousMode = room.mode;

    if (!player.isHost) {
      this.send(socket, {
        type: 'room:error',
        message: 'Solo el anfitrión puede iniciar la partida.',
      });
      return false;
    }

    if (room.players.length < 2) {
      this.send(socket, {
        type: 'room:error',
        message: 'Necesitas al menos 2 jugadores en la sala para comenzar.',
      });
      return false;
    }

    if ((room.mode === 'versus' || room.mode === 'tower-rush') && room.phase === 'finished') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_ACTION',
        message: 'Debes usar la votación de revancha para iniciar otra partida.',
      });
      return false;
    }

    if (room.phase !== 'lobby' && room.phase !== 'finished') {
      return false;
    }

    this.beginFreshMatch(room);
    return true;
  }

  public handleRematchRequest(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    if (auth.room.tournamentContext) {
      this.send(socket, {
        type: 'room:error',
        code: 'FORBIDDEN',
        message: 'Las revanchas no están permitidas en salas de torneo.',
      });
      return false;
    }
    if (auth.room.mode === 'versus' || auth.room.mode === 'tower-rush') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_ACTION',
        message: 'Debes usar la votación de revancha para iniciar otra partida.',
      });
      return false;
    }
    return this.startMatch(params, socket);
  }

  public returnToLobby(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.tournamentContext) {
      this.send(socket, {
        type: 'room:error',
        code: 'FORBIDDEN',
        message: 'No se puede regresar al lobby en una sala de torneo.',
      });
      return false;
    }

    if (room.mode !== 'tower-rush' && !player.isHost) {
      this.send(socket, {
        type: 'room:error',
        code: 'UNAUTHORIZED',
        message: 'Solo el anfitrión puede regresar la sala al lobby.',
      });
      return false;
    }

    if (room.phase !== 'finished') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_ACTION',
        message: 'No puedes regresar al lobby mientras hay una partida en curso.',
      });
      return false;
    }

    if (room.mode === 'tower-rush' && room.towerRushEngine) {
      return room.towerRushEngine.returnToLobby();
    }

    this.clearRoomTimers(room);
    if (room.versusEngine) {
      const engine = room.versusEngine;
      if (room.currentTopicId) {
        room.recentPromptsByTopic.set(
          room.currentTopicId,
          engine.getRecentPrompts()
        );
      }
      room.versusEngine = null;
      engine.dispose();
      this.pruneInactivePlayersForLobby(room);
      if (room.players.length === 0) {
        this.rooms.delete(room.code);
        this.emitRoomClosed(room.code, 'finished', 'Todos los jugadores salieron de la sala.', room.mode);
        return true;
      }
      this.rebalanceSlotsAndTeams(room);
    }
    if (room.towerRushEngine) {
      const engine = room.towerRushEngine;
      if (room.currentTopicId) {
        room.recentPromptsByTopic.set(
          room.currentTopicId,
          engine.getRecentPrompts()
        );
      }
      room.towerRushEngine = null;
      engine.dispose();
      this.pruneInactivePlayersForLobby(room);
      if (room.players.length === 0) {
        this.rooms.delete(room.code);
        this.emitRoomClosed(room.code, 'finished', 'Todos los jugadores salieron de la sala.', room.mode);
        return true;
      }
      this.rebalanceSlotsAndTeams(room);
    }
    if (room.captainOtakuEngine) {
      const engine = room.captainOtakuEngine;
      // Anular la referencia antes de cerrar invalida cualquier callback pendiente de ronda/revelación
      room.captainOtakuEngine = null;
      engine.closeMatch();
      room.captainQuestionSources.clear();
      room.captainPersistedRevealGenerations.clear();
      room.captainRevealTimerGeneration = null;
      room.captainMatchPersisted = false;
      this.pruneInactivePlayersForLobby(room);
      if (room.players.length === 0) {
        this.rooms.delete(room.code);
        this.emitRoomClosed(room.code, 'finished', 'Todos los jugadores salieron de la sala.', room.mode);
        return true;
      }
      this.rebalanceSlotsAndTeams(room);
    }
    room.phase = 'lobby';
    room.currentQuestion = null;
    room.questionQueue = [];
    room.turnEndsAt = null;
    room.remainingMsWhileValidating = null;
    room.introEndsAt = null;
    room.introSource = null;
    room.isValidating = false;
    room.isTransitioning = false;
    room.ascendingLevel = null;
    room.roulette = null;
    room.result = null;
    room.feedback = null;
    room.floors = [];
    room.usedAnswers = [];
    room.publicUsedAnswers = [];
    room.activePlayerId = null;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    this.emitSnapshot(room);
    this.notifyDirectoryChange(room.mode, room.visibility === 'public');
    return true;
  }

  public selectAvatar(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      avatarId: string;
      unlockedAvatarIds?: string[];
    },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.phase !== 'lobby') {
      this.send(socket, {
        type: 'room:error',
        code: 'MATCH_IN_PROGRESS',
        message: 'Solo puedes cambiar de avatar en el lobby.',
      });
      return false;
    }

    if (params.unlockedAvatarIds) {
      player.unlockedAvatarIds = params.unlockedAvatarIds;
    }

    if (!isValidAvatarId(params.avatarId)) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_AVATAR',
        message: 'Avatar no válido.',
      });
      return false;
    }

    if (!this.options.allowAllAvatarsInDev) {
      if (!player.accountPlayerId && params.avatarId !== DEFAULT_AVATAR_ID) {
        this.send(socket, {
          type: 'room:error',
          code: 'AVATAR_NOT_OWNED',
          message: 'Los invitados solo pueden usar el avatar inicial.',
        });
        return false;
      }

      if (
        player.accountPlayerId &&
        !isAvatarUnlockedForPlayer(params.avatarId, player.unlockedAvatarIds)
      ) {
        this.send(socket, {
          type: 'room:error',
          code: 'AVATAR_NOT_OWNED',
          message: 'No tienes desbloqueado este avatar.',
        });
        return false;
      }
    }

    if (player.avatarId === params.avatarId) {
      return true;
    }

    player.avatarId = params.avatarId;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    return true;
  }

  public async submitVersusAnswer(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      roundId: number;
      answer: string;
    },
    socket: RoomSocketLike
  ): Promise<boolean> {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'versus' || !room.versusEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Versus.',
      });
      return false;
    }

    const res = await room.versusEngine.submitAnswer(
      player.id,
      params.roundId,
      params.answer
    );
    if (!res.accepted) {
      if (res.reason !== 'EMPTY_ANSWER' && res.reason !== 'STALE_VALIDATION') {
        this.send(socket, {
          type: 'room:error',
          code: res.reason ?? 'ANSWER_REJECTED',
          message: 'No se pudo procesar tu respuesta en esta ronda.',
        });
      }
      return false;
    }

    room.lastActivityAt = Date.now();
    return true;
  }

  public spectateLeaveVersus(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'versus' || !room.versusEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Versus.',
      });
      return false;
    }

    const engine = room.versusEngine;
    const enginePlayer = engine.getPlayerById(player.id);
    if (!enginePlayer || enginePlayer.participationState === 'active') {
      this.send(socket, {
        type: 'room:error',
        code: 'CANNOT_SPECTATE_LEAVE',
        message: 'Solo los jugadores eliminados o en podio pueden salir como espectadores.',
      });
      return false;
    }

    player.socket = null;
    player.connected = false;
    this.socketMembership.delete(socket);

    const idx = room.players.findIndex((p) => p.id === player.id);
    if (idx >= 0) {
      const [removed] = room.players.splice(idx, 1);
      if (removed.disconnectTimer) clearTimeout(removed.disconnectTimer);
    }

    if (room.players.length > 0 && room.hostPlayerId === player.id) {
      const nextHost =
        room.players.find((p) => p.connected) ?? room.players[0];
      nextHost.isHost = true;
      room.hostPlayerId = nextHost.id;
      engine.syncHost(nextHost.id);
    }

    const ok = engine.spectateLeave(player.id);
    if (!ok) {
      this.send(socket, {
        type: 'room:error',
        code: 'CANNOT_SPECTATE_LEAVE',
        message: 'Solo los jugadores eliminados o en podio pueden salir como espectadores.',
      });
      return false;
    }

    if (!this.rooms.has(room.code)) {
      return true;
    }

    if (room.players.length === 0) {
      this.clearRoomTimers(room);
      room.versusEngine?.dispose();
      room.versusEngine = null;
      room.towerRushEngine?.dispose();
      room.towerRushEngine = null;
      room.captainOtakuEngine?.closeMatch();
      room.captainOtakuEngine = null;
      this.rooms.delete(room.code);
      this.emitRoomClosed(room.code, 'finished', 'Todos los jugadores salieron de la sala.');
      return true;
    }

    room.lastActivityAt = Date.now();
    return true;
  }

  public voteVersusRematch(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      accept: boolean;
    },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'versus' || !room.versusEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Versus.',
      });
      return false;
    }

    const ok = room.versusEngine.voteRematch(player.id, params.accept);
    if (!ok) {
      this.send(socket, {
        type: 'room:error',
        code: 'REMATCH_NOT_AVAILABLE',
        message: 'La votación de revancha no está disponible en este momento.',
      });
      return false;
    }

    room.lastActivityAt = Date.now();
    return true;
  }

  public async submitTowerRushAnswer(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      floor: number;
      answer: string;
    },
    socket: RoomSocketLike
  ): Promise<boolean> {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'tower-rush' || !room.towerRushEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Tower Rush.',
      });
      return false;
    }

    const res = await room.towerRushEngine.submitAnswer(
      player.id,
      params.floor,
      params.answer
    );
    if (!res.accepted) {
      if (res.reason === 'VALIDATION_IN_PROGRESS') {
        this.send(socket, {
          type: 'rush:answer-feedback',
          floor: params.floor,
          status: 'error',
          message: 'Validando tu respuesta anterior…',
        });
      } else if (res.reason === 'FLOOR_EXPIRED') {
        this.send(socket, {
          type: 'rush:answer-feedback',
          floor: params.floor,
          status: 'error',
          message: 'El tiempo del piso ya expiró.',
        });
      } else if (res.reason === 'FLOOR_MISMATCH' || res.reason === 'WINNER_ARBITRATION_PENDING') {
        this.send(socket, {
          type: 'rush:answer-feedback',
          floor: params.floor,
          status: 'error',
          message: 'Tu respuesta corresponde a un piso o estado ya cerrado.',
        });
      }
      return false;
    }

    room.lastActivityAt = Date.now();
    return true;
  }

  public voteTowerRushRematch(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      accept: boolean;
    },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'tower-rush' || !room.towerRushEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Tower Rush.',
      });
      return false;
    }

    const ok = room.towerRushEngine.voteRematch(player.id, params.accept);
    if (!ok) {
      this.send(socket, {
        type: 'room:error',
        code: 'REMATCH_NOT_AVAILABLE',
        message: 'La votación de revancha no está disponible en este momento.',
      });
      return false;
    }

    room.lastActivityAt = Date.now();
    return true;
  }

  private runCaptainSerialized<T>(room: InternalRoom, fn: () => Promise<T>): Promise<T> {
    const run = room.captainOpChain.then(fn, fn);
    room.captainOpChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  public async submitCaptainAction(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      actionId: string;
      turnSeq: number;
      action: CapitanOtakuPlayerAction;
    },
    socket: RoomSocketLike
  ): Promise<boolean> {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'capitan-otaku' || !room.captainOtakuEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Capitán Otaku.',
      });
      return false;
    }

    return this.runCaptainSerialized(room, async () => {
      const engine = room.captainOtakuEngine;
      if (!engine) return false;

      const res = engine.submitAction({
        playerId: player.id,
        actionId: params.actionId,
        turnSeq: params.turnSeq,
        action: params.action,
        nowMs: Date.now(),
      });

      if (!res.ok) {
        this.send(socket, {
          type: 'captain:action-rejected',
          actionId: res.actionId,
          code: res.code,
          message: res.message,
          currentTurnSeq: res.currentTurnSeq,
          deduplicated: res.deduplicated,
        });
        // Red de seguridad: si el cliente chocó con TURN_EXPIRED antes de que disparara el setTimeout,
        // resolver inmediatamente el timeout en el servidor para que la ronda nunca quede bloqueada.
        if (res.code === 'TURN_EXPIRED') {
          const handled = engine.handleTimeout({
            expectedTurnSeq: res.currentTurnSeq,
            nowMs: Date.now(),
          });
          if (handled) {
            await this.syncCaptainTimersAndPersistence(room);
            this.broadcastState(room);
          }
        }
        return false;
      }

      this.send(socket, {
        type: 'captain:action-accepted',
        actionId: res.actionId,
        turnSeq: res.acceptedTurnSeq,
        deduplicated: res.deduplicated,
        currentCaptainId: res.currentCaptainId,
        currentBidCanonical: res.currentBidCanonical,
        roundClosed: res.roundClosed,
      });

      room.lastActivityAt = Date.now();
      if (!res.deduplicated) {
        await this.syncCaptainTimersAndPersistence(room);
        this.broadcastState(room);
      }
      return true;
    });
  }

  public async submitCaptainContinue(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      roundNumber: number;
    },
    socket: RoomSocketLike
  ): Promise<boolean> {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'capitan-otaku' || !room.captainOtakuEngine) {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Capitán Otaku.',
      });
      return false;
    }

    return this.runCaptainSerialized(room, async () => {
      const engine = room.captainOtakuEngine;
      if (!engine) return false;

      const res = engine.confirmContinue({
        playerId: player.id,
        roundNumber: params.roundNumber,
        nowMs: Date.now(),
      });

      if (!res.ok) {
        if (res.code === 'REVEAL_EXPIRED') {
          const handled = engine.handleRevealTimeout({
            expectedRoundNumber: res.currentRoundNumber,
            expectedRevealGeneration: res.currentRevealGeneration,
            nowMs: Date.now(),
          });
          if (handled) {
            await this.syncCaptainTimersAndPersistence(room);
            this.broadcastState(room);
          }
          return false;
        }
        this.send(socket, {
          type: 'room:error',
          code: res.code,
          message: res.message,
        });
        return false;
      }

      room.lastActivityAt = Date.now();
      if (!res.deduplicated) {
        if (res.advanced) {
          this.clearCaptainRevealTimer(room);
          if (res.phase === 'next_round') {
            engine.startNextRound(Date.now());
            this.scheduleCaptainTurnTimer(room);
          } else if (res.phase === 'podium') {
            room.phase = 'finished';
          }
        }
        this.broadcastState(room);
      }
      return true;
    });
  }

  public syncCaptainState(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'capitan-otaku') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Capitán Otaku.',
      });
      return false;
    }

    this.send(socket, {
      type: 'room:state',
      state: this.serializeRoom(room, player.id),
    });
    return true;
  }

  private async prepareAndStartCapitanOtakuMatch(room: InternalRoom): Promise<void> {
    const expectedSeq = room.prepareSeq;
    const provider =
      this.options.captainQuestionProvider ?? new CapitanOtakuQuestionProvider();

    const targetQuestionCount =
      room.captainWinMode === 'points'
        ? CAPITAN_OTAKU_POINTS_MODE_QUESTION_BUFFER
        : room.captainRounds;

    let questions;
    try {
      questions = await provider.prepareMatchSequence({
        count: targetQuestionCount,
      });
    } catch {
      if (room.prepareSeq !== expectedSeq) return;
      room.phase = 'lobby';
      room.feedback = {
        id: ++room.feedbackCounter,
        type: 'error',
        message: 'No se pudieron preparar las preguntas de Capitán Otaku.',
      };
      this.broadcastState(room);
      return;
    }

    if (room.prepareSeq !== expectedSeq || room.players.length < 2) return;
    const minQuestionsRequired = room.captainWinMode === 'points' ? 1 : room.captainRounds;
    if (questions.length < minQuestionsRequired) {
      room.phase = 'lobby';
      room.feedback = {
        id: ++room.feedbackCounter,
        type: 'error',
        message: 'No hay suficientes preguntas disponibles para iniciar la partida.',
      };
      this.broadcastState(room);
      return;
    }

    const matchId = crypto.randomUUID();
    const sources = new Map<string, CapitanOtakuQuestionSource>();
    for (const q of questions) {
      sources.set(q.questionId, q.source);
    }

    const engine = new CapitanOtakuMatchEngine({
      matchId,
      players: room.players.map((p, idx) => ({
        id: p.id,
        seatIndex: idx,
        name: p.name,
        avatarId: p.avatarId,
        connected: p.connected,
      })),
      questions,
      winMode: room.captainWinMode,
      totalRounds: room.captainWinMode === 'points' ? questions.length : room.captainRounds,
      targetScore: room.captainWinMode === 'points' ? room.captainTargetScore : null,
      turnDurationMs: room.captainTurnSeconds * 1000,
      openingTurnDurationMs:
        room.captainTurnSeconds * 1000 + (room.captainTurnSeconds < 30 ? 5_000 : 0),
      revealDurationMs: this.options.captainRevealDurationMs ?? CAPITAN_OTAKU_REVEAL_DURATION_MS,
      revealSuspenseDurationMs:
        this.options.captainRevealSuspenseDurationMs ?? CAPITAN_OTAKU_REVEAL_SUSPENSE_MS,
    });

    if (this.options.captainRepository) {
      try {
        await this.options.captainRepository.createMatchWithParticipants({
          matchId,
          idempotencyKey: `capitan:${room.roomId}:m${room.seriesMatchesPlayed}:${matchId}`,
          roomCode: room.code,
          participants: room.players.map((p, idx) => ({
            participantKey: p.id,
            playerId: p.accountPlayerId,
            displayName: p.name,
            avatarId: p.avatarId,
            seatIndex: idx,
          })),
        });
      } catch (err) {
        logServerWarn('[roomManager] Error creando partida Capitán Otaku:', err);
        room.phase = 'lobby';
        this.broadcastState(room);
        return;
      }
    }

    if (room.prepareSeq !== expectedSeq || room.players.length < 2) return;

    room.captainOtakuEngine = engine;
    room.captainQuestionSources = sources;
    room.captainMatchPersisted = Boolean(this.options.captainRepository);
    room.captainPersistedRevealGenerations = new Set();
    room.captainRevealTimerGeneration = null;
    room.seriesMatchesPlayed += 1;

    // Secuencia cinematográfica estándar de ANIME TOWER (7220 ms: 3000 portada + apertura + título + ¡COMIENCEN!)
    // antes de iniciar la Ronda 1 con sus 20 segundos completos de apuesta.
    const introMs =
      this.options.captainIntroDurationMs ??
      this.options.introDurationMs ??
      7_220;
    if (introMs > 0) {
      room.phase = 'intro';
      room.introSource = 'manual';
      room.introEndsAt = Date.now() + introMs;
      this.broadcastState(room);

      room.phaseTimer = setTimeout(() => {
        room.phaseTimer = null;
        if (room.captainOtakuEngine !== engine || room.prepareSeq !== expectedSeq) return;
        room.phase = 'playing';
        room.introEndsAt = null;
        engine.startNextRound(Date.now());
        this.scheduleCaptainTurnTimer(room);
        this.broadcastState(room);
      }, introMs);
      if (typeof room.phaseTimer.unref === 'function') {
        room.phaseTimer.unref();
      }
      return;
    }

    room.phase = 'playing';
    room.introEndsAt = null;
    engine.startNextRound(Date.now());
    this.scheduleCaptainTurnTimer(room);
    this.broadcastState(room);
  }

  private clearCaptainRevealTimer(room: InternalRoom): void {
    if (room.captainRevealTimer) {
      clearTimeout(room.captainRevealTimer);
      room.captainRevealTimer = null;
    }
    room.captainRevealTimerGeneration = null;
  }

  private scheduleCaptainRevealTimer(room: InternalRoom): void {
    const engine = room.captainOtakuEngine;
    if (!engine) return;
    const pub = engine.getPublicState();
    if (pub.phase === 'round_suspense' && pub.suspenseEndsAtMs !== null) {
      if (
        room.captainRevealTimer !== null &&
        room.captainRevealTimerGeneration === -(pub.roundNumber * 1000 + 1)
      ) {
        return;
      }
      this.clearCaptainRevealTimer(room);
      const expectedRoundNumber = pub.roundNumber;
      const targetEndsAtMs = pub.suspenseEndsAtMs;
      const delayMs = Math.max(0, targetEndsAtMs - Date.now());
      room.captainRevealTimerGeneration = -(expectedRoundNumber * 1000 + 1);
      room.captainRevealTimer = setTimeout(() => {
        room.captainRevealTimer = null;
        room.captainRevealTimerGeneration = null;
        void this.runCaptainSerialized(room, async () => {
          if (room.captainOtakuEngine !== engine) return;
          const cur = engine.getPublicState();
          if (cur.phase !== 'round_suspense' || cur.roundNumber !== expectedRoundNumber) {
            return;
          }
          if (cur.suspenseEndsAtMs !== null && Date.now() < cur.suspenseEndsAtMs) {
            this.scheduleCaptainRevealTimer(room);
            return;
          }
          const finished = engine.finishRevealSuspense({
            expectedRoundNumber,
            nowMs: Date.now(),
          });
          if (finished) {
            await this.syncCaptainTimersAndPersistence(room);
            this.broadcastState(room);
          }
        });
      }, delayMs);
      if (typeof room.captainRevealTimer.unref === 'function') {
        room.captainRevealTimer.unref();
      }
      return;
    }

    if (pub.phase !== 'round_reveal' || pub.revealEndsAtMs === null) return;

    // Preservar el temporizador original si ya está corriendo para esta misma revelación
    if (
      room.captainRevealTimer !== null &&
      room.captainRevealTimerGeneration === pub.revealGeneration
    ) {
      return;
    }

    this.clearCaptainRevealTimer(room);

    const expectedRoundNumber = pub.roundNumber;
    const expectedRevealGeneration = pub.revealGeneration;
    const targetEndsAtMs = pub.revealEndsAtMs;
    const delayMs = Math.max(0, targetEndsAtMs - Date.now()) + 30;
    room.captainRevealTimerGeneration = expectedRevealGeneration;
    room.captainRevealTimer = setTimeout(() => {
      room.captainRevealTimer = null;
      room.captainRevealTimerGeneration = null;
      void this.runCaptainSerialized(room, async () => {
        if (room.captainOtakuEngine !== engine) return;
        const cur = engine.getPublicState();
        if (
          cur.phase !== 'round_reveal' ||
          cur.roundNumber !== expectedRoundNumber ||
          cur.revealGeneration !== expectedRevealGeneration
        ) {
          return;
        }
        const now = Date.now();
        if (now < targetEndsAtMs) {
          this.scheduleCaptainRevealTimer(room);
          return;
        }
        const handled = engine.handleRevealTimeout({
          expectedRoundNumber,
          expectedRevealGeneration,
          nowMs: now,
        });
        if (!handled) return;
        const after = engine.getPublicState();
        if (after.phase === 'next_round') {
          engine.startNextRound(now);
          this.scheduleCaptainTurnTimer(room);
        } else if (after.phase === 'podium') {
          room.phase = 'finished';
        }
        this.broadcastState(room);
      });
    }, delayMs);
    if (typeof room.captainRevealTimer.unref === 'function') {
      room.captainRevealTimer.unref();
    }
  }

  private scheduleCaptainTurnTimer(room: InternalRoom): void {
    if (room.captainTurnTimer) {
      clearTimeout(room.captainTurnTimer);
      room.captainTurnTimer = null;
    }
    const engine = room.captainOtakuEngine;
    if (!engine) return;
    const pub = engine.getPublicState();
    if (pub.phase !== 'betting' || pub.turnEndsAtMs === null) return;

    const expectedTurnSeq = pub.turnSeq;
    const targetEndsAtMs = pub.turnEndsAtMs;
    // Pequeño margen (+30ms) para evitar que setTimeout dispare 1-15ms antes en Windows.
    const delayMs = Math.max(0, targetEndsAtMs - Date.now()) + 30;
    room.captainTurnTimer = setTimeout(() => {
      room.captainTurnTimer = null;
      void this.runCaptainSerialized(room, async () => {
        if (room.captainOtakuEngine !== engine) return;
        const now = Date.now();
        // Si el timer del SO despertó antes del deadline real, reprogramar por el resto exacto.
        if (now < targetEndsAtMs) {
          this.scheduleCaptainTurnTimer(room);
          return;
        }
        const handled = engine.handleTimeout({
          expectedTurnSeq,
          nowMs: now,
        });
        if (handled) {
          await this.syncCaptainTimersAndPersistence(room);
          this.broadcastState(room);
        }
      });
    }, delayMs);
    if (typeof room.captainTurnTimer.unref === 'function') {
      room.captainTurnTimer.unref();
    }
  }

  private async syncCaptainTimersAndPersistence(room: InternalRoom): Promise<void> {
    const engine = room.captainOtakuEngine;
    if (!engine) return;

    const pub = engine.getPublicState();
    if (pub.phase === 'betting') {
      this.clearCaptainRevealTimer(room);
      this.scheduleCaptainTurnTimer(room);
      return;
    }

    if (room.captainTurnTimer) {
      clearTimeout(room.captainTurnTimer);
      room.captainTurnTimer = null;
    }

    if (pub.phase === 'next_round') {
      this.clearCaptainRevealTimer(room);
      engine.startNextRound(Date.now());
      this.scheduleCaptainTurnTimer(room);
      return;
    }

    if (pub.phase === 'round_suspense') {
      this.scheduleCaptainRevealTimer(room);
      return;
    }

    if (pub.phase === 'round_reveal') {
      // Persistir la ronda resuelta de manera idempotente (una sola vez por revealGeneration)
      if (
        this.options.captainRepository &&
        room.captainMatchPersisted &&
        !room.captainPersistedRevealGenerations.has(pub.revealGeneration)
      ) {
        const snap = engine.getServerSnapshot();
        const latest = snap.roundHistory[snap.roundHistory.length - 1];
        if (latest) {
          const source = room.captainQuestionSources.get(latest.questionId) ?? 'wiki';
          try {
            await this.options.captainRepository.persistResolvedRound({
              matchId: snap.matchId,
              questionSource: source,
              round: latest,
            });
            room.captainPersistedRevealGenerations.add(pub.revealGeneration);
          } catch (err) {
            logServerWarn('[roomManager] Error persistiendo ronda Capitán Otaku:', err);
            for (const p of room.players) {
              if (p.socket) {
                this.send(p.socket, {
                  type: 'room:error',
                  code: 'PERSISTENCE_FAILED',
                  message: 'No se pudo guardar el resultado de la ronda en la base de datos.',
                });
              }
            }
            return;
          }
        }
      }

      // Programar (o preservar si ya existe para esta misma revelación) el timer autoritativo de 10s
      this.scheduleCaptainRevealTimer(room);
    } else if (pub.phase === 'podium' || pub.phase === 'closed') {
      this.clearCaptainRevealTimer(room);
      room.phase = 'finished';
    }
  }

  public async submitAnswer(
    params: {
      code: string;
      playerId: string;
      playerToken: string;
      answer: string;
    },
    socket: RoomSocketLike
  ): Promise<boolean> {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode !== 'survival') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_MODE',
        message: 'Este evento solo aplica al modo Supervivencia.',
      });
      return false;
    }

    if (room.phase !== 'playing' || !room.currentQuestion) {
      return false;
    }
    if (room.activePlayerId !== player.id) {
      this.send(socket, {
        type: 'room:error',
        message: 'Espera tu turno para responder.',
      });
      return false;
    }
    if (room.isValidating || room.isTransitioning) {
      return false;
    }

    const trimmed =
      typeof params.answer === 'string' ? params.answer.trim().slice(0, 140) : '';
    if (!trimmed) return false;

    const currentQuestion = room.currentQuestion;
    const remainingMs = room.turnEndsAt
      ? Math.max(0, room.turnEndsAt - Date.now())
      : 0;
    if (remainingMs <= 0) {
      return false;
    }

    // Pause turn timer during validation so network latency never penalizes the player.
    // Clear turnEndsAt and broadcast pausedRemainingMs so every connected client visually
    // freezes the countdown clock at the exact remaining second.
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.remainingMsWhileValidating = remainingMs;
    room.turnEndsAt = null;
    room.isValidating = true;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);

    const validator = this.options.validateAnswer ?? validateAnswerWithAI;
    let verdict;
    try {
      verdict = await validator({
        userAnswer: trimmed,
        question: currentQuestion,
        usedAnswers: room.usedAnswers,
        confidenceThreshold: 0.72,
        dynamicAliasesByCanonicalId: this.options.getDynamicAliasesForTopic?.(
          currentQuestion.topicId
        ),
        learningContext: {
          accountPlayerId: player.accountPlayerId ?? null,
          verifiedMatchKey: `online:${room.roomId}:m${room.seriesMatchesPlayed}`,
        },
      });
    } catch {
      verdict = {
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: 0,
        reason: 'Error temporal de conexión con el validador IA. Puedes reintentar sin penalización.',
        alreadyUsed: false,
        source: 'local' as const,
        connectionError: true,
      };
    }

    // Re-check room state in case room was reset/closed while awaiting AI
    if (
      !this.rooms.has(room.code) ||
      room.phase !== 'playing' ||
      room.currentQuestion?.id !== currentQuestion.id
    ) {
      return false;
    }

    const savedRemainingMs = room.remainingMsWhileValidating ?? remainingMs;
    room.isValidating = false;

    if (verdict.connectionError) {
      this.pushFeedback(room, {
        type: 'error',
        message:
          verdict.reason ||
          'Error temporal de conexión con el validador IA. Intenta de nuevo sin penalización.',
        actorName: player.name,
        actorSlot: player.slot,
      });
      this.resumeTurnTimer(room, savedRemainingMs);
      this.broadcastState(room);
      return true;
    }

    if (verdict.alreadyUsed) {
      this.pushFeedback(room, {
        type: 'duplicate',
        message: verdict.reason || 'Esa respuesta ya fue sellada en esta torre.',
        actorName: player.name,
        actorSlot: player.slot,
      });
      this.resumeTurnTimer(room, savedRemainingMs);
      this.broadcastState(room);
      return true;
    }

    if (!verdict.isValid) {
      player.wrongAttempts += 1;
      player.currentStreak = 0;
      room.turnWrongAttempts = (room.turnWrongAttempts ?? 0) + 1;
      this.emitQuestionAnalyticsSafe({
        eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${currentQuestion.level}:p${player.id}:w${player.wrongAttempts}`,
        question: currentQuestion,
        floor: currentQuestion.level,
        trustLevel: 'server_verified',
        outcome: 'wrong',
        canonicalId: null,
        responseTimeMs:
          room.turnStartedAtMs != null
            ? Math.max(0, Date.now() - room.turnStartedAtMs)
            : null,
      });
      this.pushFeedback(room, {
        type: 'invalid',
        message: verdict.reason || 'Respuesta incorrecta. ¡Sigue intentando!',
        actorName: player.name,
        actorSlot: player.slot,
      });
      this.resumeTurnTimer(room, savedRemainingMs);
      this.broadcastState(room);
      return true;
    }

    // ACCEPTED ANSWER!
    room.remainingMsWhileValidating = null;
    const remainingSec = Math.ceil(savedRemainingMs / 1000);
    const timeUsedSec = Math.max(1, QUESTION_TIME_LIMIT_SECONDS - remainingSec);
    const scoreBreakdown = calculateLevelScore(currentQuestion.level, remainingSec);
    const knownEntry = currentQuestion.knownAnswers.find(
      (k) => k.canonicalId === verdict.canonicalId
    );

    const newUsed: UsedAnswerRecord = {
      level: currentQuestion.level,
      canonicalId: verdict.canonicalId,
      canonicalName: verdict.canonicalAnswer,
      rawInput: trimmed,
      aliases: knownEntry?.aliases ?? [],
      questionPrompt: currentQuestion.prompt,
    };
    room.usedAnswers.push(newUsed);
    room.publicUsedAnswers.push({
      level: currentQuestion.level,
      canonicalName: verdict.canonicalAnswer,
      playerSlot: player.slot,
      playerName: player.name,
      team: player.team,
    });

    player.floorsCleared += 1;
    player.correctAnswers += 1;
    player.currentStreak += 1;
    player.bestStreak = Math.max(player.bestStreak, player.currentStreak);
    player.score += scoreBreakdown.totalPoints;
    player.fastestSeconds =
      player.fastestSeconds === null
        ? timeUsedSec
        : Math.min(player.fastestSeconds, timeUsedSec);

    this.emitQuestionAnalyticsSafe({
      eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${currentQuestion.level}:p${player.id}:ok`,
      question: currentQuestion,
      floor: currentQuestion.level,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: verdict.canonicalId || null,
      responseTimeMs:
        room.turnStartedAtMs != null
          ? Math.max(0, Date.now() - room.turnStartedAtMs)
          : null,
    });

    this.emitPlayerQuestionSafe({
      eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${currentQuestion.level}:p${player.id}:turn`,
      question: currentQuestion,
      floor: currentQuestion.level,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: (room.turnWrongAttempts ?? 0) + 1,
      solveTimeMs:
        room.turnStartedAtMs != null
          ? Math.max(0, Date.now() - room.turnStartedAtMs)
          : null,
      canonicalId: verdict.canonicalId || null,
    });

    room.floors = [
      ...room.floors.filter((f) => f.level !== currentQuestion.level),
      {
        level: currentQuestion.level,
        status: 'completed',
        answer: verdict.canonicalAnswer,
        playerSlot: player.slot,
        playerName: player.name,
        team: player.team,
      },
    ];

    room.isTransitioning = true;
    room.ascendingLevel = currentQuestion.level;
    room.turnEndsAt = null;
    this.pushFeedback(room, {
      type: 'accepted',
      message: `${player.name} selló: ${verdict.canonicalAnswer}`,
      actorName: player.name,
      actorSlot: player.slot,
      points: scoreBreakdown.totalPoints,
    });
    this.broadcastState(room);

    // Immediately select predictive local Floor 7 once Floor 6 is sealed
    if (
      currentQuestion.level === 6 &&
      room.questionQueue.length < LOCAL_BANK_MAX_FLOOR &&
      room.currentTopicId
    ) {
      const floor7 = selectPredictiveFloor7Question({
        topicId: room.currentTopicId,
        usedAnswers: room.usedAnswers,
        askedPrompts: room.questionQueue.map((q) => q.prompt),
        askedQuestions: room.questionQueue,
        alreadyTargetedIds: [],
      });
      room.questionQueue.push(floor7);
      room.questionQueue.sort((a, b) => a.level - b.level);
      const prevRecent = room.recentPromptsByTopic.get(room.currentTopicId) ?? [];
      room.recentPromptsByTopic.set(
        room.currentTopicId,
        [...prevRecent, floor7.prompt].slice(-24)
      );
    }

    // Pre-fetch Floor 8+ silently once Floor 6+ is sealed
    if (room.activeFloorNumber >= 6) {
      void this.ensureUpcomingFloorReady(room, room.activeFloorNumber + 2);
    }

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      void this.advanceToNextFloor(room, player.id);
    }, FLOOR_TRANSITION_MS);

    return true;
  }

  public forfeitTurn(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): boolean {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return false;
    const { room, player } = auth;

    if (room.mode === 'tower-rush') {
      this.send(socket, {
        type: 'room:error',
        code: 'INVALID_ACTION',
        message: 'Tower Rush no permite rendirse.',
      });
      return false;
    }

    if (room.mode === 'versus' && room.versusEngine) {
      return room.versusEngine.forfeitPlayer(player.id);
    }

    if (room.phase !== 'playing' || room.activePlayerId !== player.id || room.isTransitioning) {
      return false;
    }

    this.resolvePlayerFall(room, player, 'forfeit');
    return true;
  }

  public leaveRoom(
    params: { code: string; playerId: string; playerToken: string },
    socket: RoomSocketLike
  ): void {
    const auth = this.authenticatePlayer(params.code, params.playerId, params.playerToken, socket);
    if (!auth) return;
    this.removePlayerFromRoom(auth.room, auth.player.id, true);
  }

  public handleDisconnect(socket: RoomSocketLike): void {
    this.unsubscribeDirectory(socket);
    this.cancelQuickMatch(socket, { silent: true });
    const membership = this.socketMembership.get(socket);
    if (!membership) return;
    this.socketMembership.delete(socket);

    const room = this.rooms.get(membership.code);
    if (!room) return;
    const player = room.players.find((p) => p.id === membership.playerId);
    if (!player || player.socket !== socket) return;

    player.socket = null;
    player.connected = false;
    room.lastActivityAt = Date.now();
    if (room.mode === 'versus' && room.versusEngine) {
      // VersusMatchEngine.setPlayerConnection invokes onStateChanged -> broadcastState
      room.versusEngine.setPlayerConnection(player.id, false);
    } else if (room.mode === 'tower-rush' && room.towerRushEngine) {
      room.towerRushEngine.setPlayerConnection(player.id, false);
    } else if (room.mode === 'capitan-otaku' && room.captainOtakuEngine) {
      room.captainOtakuEngine.setPlayerConnection(player.id, false);
      this.broadcastState(room);
    } else {
      this.broadcastState(room);
    }

    // Give a brief reconnection grace window before removing from lobby
    if (room.phase === 'lobby') {
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
      }
      const graceMs = this.options.lobbyDisconnectGraceMs ?? 15_000;
      player.disconnectTimer = setTimeout(() => {
        player.disconnectTimer = null;
        if (!player.connected && room.phase === 'lobby') {
          this.removePlayerFromRoom(room, player.id, false);
        }
      }, graceMs);
    }
  }

  private beginFreshMatch(room: InternalRoom): void {
    this.clearRoomTimers(room);
    room.prepareSeq += 1;
    room.roundNumber = 0;
    room.playedTopicIds = [];
    room.towerHistory = [];
    room.eliminationCount = 0;
    room.result = null;
    room.feedback = null;
    room.ascendingLevel = null;
    room.isValidating = false;
    room.isTransitioning = false;
    room.matchStartedAt = Date.now();
    room.departedPlayers = [];

    for (const p of room.players) {
      p.lives = room.initialLives;
      p.maxLives = room.initialLives;
      p.eliminated = false;
      p.eliminatedAtOrder = null;
      p.floorsCleared = 0;
      p.score = 0;
      p.fastestSeconds = null;
      p.towersSurvived = 0;
      p.correctAnswers = 0;
      p.wrongAttempts = 0;
      p.currentStreak = 0;
      p.bestStreak = 0;
      p.outcomeStatus = 'completed';
    }

    // Alternate starter on rematches
    const startIdx = room.seriesMatchesPlayed % room.players.length;
    room.activePlayerId = room.players[startIdx]?.id ?? room.players[0].id;
    room.lastActivityAt = Date.now();

    if (room.mode === 'capitan-otaku') {
      this.notifyDirectoryChange(room.mode, room.visibility === 'public');
      void this.prepareAndStartCapitanOtakuMatch(room);
      return;
    }

    if ((room.mode === 'versus' || room.mode === 'tower-rush') && room.topicMode === 'manual') {
      const topic = getTopicById(room.selectedTopicId) ?? ALL_TOPICS[0];
      this.startTowerRound(room, topic, 'manual');
      this.notifyDirectoryChange(room.mode, room.visibility === 'public');
      return;
    }

    this.triggerRouletteRound(room);
    this.notifyDirectoryChange(room.mode, room.visibility === 'public');
  }

  private triggerRouletteRound(room: InternalRoom, notice?: string): void {
    this.clearRoomTimers(room);
    const pool = getPoolTopics(room.poolFilter);
    const playedSet = new Set(room.playedTopicIds);
    let available = pool.filter((t) => !playedSet.has(t.id));
    if (available.length === 0) {
      room.playedTopicIds = [];
      available = pool;
    }

    const picked = available[crypto.randomInt(available.length)];
    const candidateIds: string[] = [];
    const shuffled = [...available].sort(() => crypto.randomInt(3) - 1);
    for (const t of shuffled) {
      if (t.id !== picked.id && candidateIds.length < 11) {
        candidateIds.push(t.id);
      }
    }
    candidateIds.push(picked.id);

    room.phase = 'roulette';
    room.roulette = {
      candidateTopicIds: candidateIds,
      selectedTopicId: picked.id,
      selectedTopicName: picked.name,
      revealEndsAt: Date.now() + ROULETTE_DURATION_MS,
      notice,
    };
    room.currentQuestion = null;
    room.turnEndsAt = null;
    room.remainingMsWhileValidating = null;
    room.introEndsAt = null;
    room.introSource = null;
    room.ascendingLevel = null;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      if (!this.rooms.has(room.code) || room.phase !== 'roulette') return;
      this.startTowerRound(room, picked, 'roulette');
    }, ROULETTE_DURATION_MS);
  }

  private startTowerRound(
    room: InternalRoom,
    topic: TopicDefinition,
    source: 'manual' | 'roulette'
  ): void {
    if (room.mode === 'versus') {
      this.startVersusEngineMatch(room, topic, source);
      return;
    }
    if (room.mode === 'tower-rush') {
      void this.prepareAndStartTowerRushMatch(room, topic, source);
      return;
    }

    this.clearRoomTimers(room);
    room.roundNumber += 1;
    room.playedTopicIds.push(topic.id);
    room.currentTopicId = topic.id;
    room.currentTopicName = topic.name;
    if (!room.towerOverriddenByHost) {
      room.selectedTowerId = getDefaultTowerIdForTopic(topic.id);
    }
    room.roulette = null;
    room.usedAnswers = [];
    room.publicUsedAnswers = [];
    room.floors = [];
    room.activeFloorNumber = 1;
    room.ascendingLevel = null;
    room.isValidating = false;
    room.isTransitioning = false;
    room.remainingMsWhileValidating = null;
    room.turnEndsAt = null;
    room.prefetchingFloor = null;

    const recentForTopic = room.recentPromptsByTopic.get(topic.id) ?? [];
    const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, recentForTopic);
    room.recentPromptsByTopic.set(
      topic.id,
      [...recentForTopic, ...seedQuestions.map((q) => q.prompt)].slice(-24)
    );
    room.questionQueue = [...seedQuestions];
    room.currentQuestion = room.questionQueue[0] ?? null;

    const introDurationMs =
      this.options.introDurationMs !== undefined
        ? Math.max(0, this.options.introDurationMs)
        : INTRO_COVER_DURATION_MS;

    const activatePlayingPhase = () => {
      if (!this.rooms.has(room.code)) return;
      room.phase = 'playing';
      room.introEndsAt = null;
      this.pushFeedback(room, {
        type: 'info',
        message: `¡Torre de ${topic.name} abierta! 30 segundos por piso.`,
      });
      this.startTurnTimer(room);
      this.broadcastState(room);
      this.emitSnapshot(room);
    };

    if (introDurationMs === 0) {
      room.introSource = source;
      activatePlayingPhase();
      return;
    }

    room.phase = 'intro';
    room.introSource = source;
    room.introEndsAt = Date.now() + introDurationMs;
    room.feedback = null;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    this.emitSnapshot(room);

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      if (!this.rooms.has(room.code) || room.phase !== 'intro') return;
      activatePlayingPhase();
    }, introDurationMs);
  }

  private async ensureUpcomingFloorReady(
    room: InternalRoom,
    neededFloor: number
  ): Promise<void> {
    if (room.questionQueue.length >= neededFloor || !room.currentTopicId) {
      return;
    }

    const topicId = room.currentTopicId;

    // Fulfill Floors 1–7 strictly from the curated local bank (Floor 7 predictively)
    while (
      room.questionQueue.length < Math.min(neededFloor, LOCAL_BANK_MAX_FLOOR)
    ) {
      const nextLvl = room.questionQueue.length + 1;
      const localQuestion =
        nextLvl === LOCAL_BANK_MAX_FLOOR
          ? selectPredictiveFloor7Question({
              topicId,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: [],
            })
          : buildInfiniteLocalFallbackQuestion({
              topicId,
              targetLevel: nextLvl,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: room.questionQueue
                .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
                .map((q) => q.mostObviousCanonicalId),
            });
      room.questionQueue.push(localQuestion);
      room.questionQueue.sort((a, b) => a.level - b.level);
    }

    if (room.questionQueue.length >= neededFloor) {
      return;
    }

    if (room.prefetchingFloor === neededFloor) return;
    room.prefetchingFloor = neededFloor;

    const targetStart = room.questionQueue.length + 1;
    const askedPrompts = room.questionQueue.map((q) => q.prompt);
    const alreadyTargetedIds = room.questionQueue
      .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
      .map((q) => q.mostObviousCanonicalId);

    try {
      if (this.options.useAi !== false && targetStart > LOCAL_BANK_MAX_FLOOR) {
        const generator =
          this.options.generateInfiniteNext ??
          generateInfiniteNextQuestionsWithAI;
        const res = await generator({
          topicId,
          startLevel: targetStart,
          count: 2,
          usedAnswers: room.usedAnswers,
          askedPrompts,
          alreadyTargetedIds,
          useAiGeneration: true,
        });
        if (room.currentTopicId === topicId && res.questions.length > 0) {
          room.questionQueue = mergeUniqueUpcomingQuestions({
            existing: room.questionQueue,
            incoming: res.questions,
            topicId,
            usedAnswers: room.usedAnswers,
          });
          return;
        }
      }
    } catch {
      // Fallback below
    } finally {
      room.prefetchingFloor = null;
    }

    if (room.currentTopicId !== topicId) return;
    while (room.questionQueue.length < neededFloor + 1) {
      const nextLvl = room.questionQueue.length + 1;
      const fallback =
        nextLvl === LOCAL_BANK_MAX_FLOOR
          ? selectPredictiveFloor7Question({
              topicId,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: [],
            })
          : buildInfiniteLocalFallbackQuestion({
              topicId,
              targetLevel: nextLvl,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: room.questionQueue
                .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
                .map((q) => q.mostObviousCanonicalId),
            });
      room.questionQueue.push(fallback);
    }
  }

  private async advanceToNextFloor(
    room: InternalRoom,
    previousPlayerId: string
  ): Promise<void> {
    if (!this.rooms.has(room.code) || room.phase !== 'playing') return;

    const nextFloor = room.activeFloorNumber + 1;
    if (room.questionQueue.length < nextFloor) {
      await this.ensureUpcomingFloorReady(room, nextFloor);
    }
    if (!this.rooms.has(room.code) || room.phase !== 'playing') return;

    if (room.questionQueue.length < nextFloor && room.currentTopicId) {
      const fallback =
        nextFloor === LOCAL_BANK_MAX_FLOOR
          ? selectPredictiveFloor7Question({
              topicId: room.currentTopicId,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: [],
            })
          : buildInfiniteLocalFallbackQuestion({
              topicId: room.currentTopicId,
              targetLevel: nextFloor,
              usedAnswers: room.usedAnswers,
              askedPrompts: room.questionQueue.map((q) => q.prompt),
              askedQuestions: room.questionQueue,
              alreadyTargetedIds: room.questionQueue
                .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
                .map((q) => q.mostObviousCanonicalId),
            });
      room.questionQueue.push(fallback);
    }

    const nextPlayer = this.findNextLivingPlayer(room, previousPlayerId);
    room.activeFloorNumber = nextFloor;
    room.activePlayerId = nextPlayer?.id ?? previousPlayerId;
    room.currentQuestion = room.questionQueue[nextFloor - 1] ?? null;
    room.ascendingLevel = null;
    room.isTransitioning = false;
    room.feedback = null;

    this.startTurnTimer(room);
    this.broadcastState(room);
    this.emitSnapshot(room);

    // Pre-fetch Floor 8+ ahead silently ONLY once Floor 6 is sealed and players reach Floor 7+
    if (nextFloor >= 7 && room.questionQueue.length - nextFloor <= 1) {
      void this.ensureUpcomingFloorReady(room, nextFloor + 2);
    }
  }

  private startTurnTimer(room: InternalRoom): void {
    room.turnStartedAtMs = Date.now();
    room.turnWrongAttempts = 0;
    this.resumeTurnTimer(room, QUESTION_TIME_LIMIT_SECONDS * 1000);
  }

  private resumeTurnTimer(room: InternalRoom, durationMs: number): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    const clampedMs = Math.max(250, durationMs);
    room.turnEndsAt = Date.now() + clampedMs;
    room.remainingMsWhileValidating = null;

    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      if (!this.rooms.has(room.code) || room.phase !== 'playing') return;
      const active = room.players.find((p) => p.id === room.activePlayerId);
      if (!active) return;
      this.resolvePlayerFall(room, active, 'timeout');
    }, clampedMs);
  }

  private resolvePlayerFall(
    room: InternalRoom,
    fallenPlayer: InternalPlayer,
    reason: 'timeout' | 'forfeit'
  ): void {
    this.clearRoomTimers(room);
    room.isValidating = false;
    room.isTransitioning = false;
    room.turnEndsAt = null;
    room.remainingMsWhileValidating = null;
    room.introEndsAt = null;
    room.ascendingLevel = null;

    const decisiveFloor = room.activeFloorNumber;
    const decisivePrompt = room.currentQuestion?.prompt ?? '';
    const decisiveTopicId = room.currentTopicId ?? 'naruto';
    const decisiveTopicName = room.currentTopicName ?? 'Anime';
    if (reason === 'timeout' && room.currentQuestion) {
      this.emitQuestionAnalyticsSafe({
        eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${decisiveFloor}:p${fallenPlayer.id}:timeout`,
        question: room.currentQuestion,
        floor: decisiveFloor,
        trustLevel: 'server_verified',
        outcome: 'no_response',
        canonicalId: null,
        responseTimeMs: null,
      });
      // Timeout resolves this player's exposure: with prior wrong tries it is a failure,
      // otherwise a pure no-response. A forfeit is deliberately NOT recorded as either.
      this.emitPlayerQuestionSafe({
        eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${decisiveFloor}:p${fallenPlayer.id}:turn`,
        question: room.currentQuestion,
        floor: decisiveFloor,
        trustLevel: 'server_verified',
        resolution: (room.turnWrongAttempts ?? 0) > 0 ? 'failed' : 'no_response',
        attempts: room.turnWrongAttempts ?? 0,
        solveTimeMs: null,
        canonicalId: null,
      });
    } else if (
      reason === 'forfeit' &&
      room.phase === 'playing' &&
      room.currentQuestion &&
      room.turnStartedAtMs != null
    ) {
      // A presented question forfeited mid-turn still counts as an AI bank exposure
      // without polluting question_performance_stats with synthetic failed/no_response outcomes.
      try {
        this.options.onAiBankQuestionExposed?.({
          eventId: `sv:${room.roomId}:m${room.seriesMatchesPlayed}:r${room.roundNumber}:f${decisiveFloor}:p${fallenPlayer.id}:turn`,
          question: room.currentQuestion,
        });
      } catch {
        // Bank exposure tracking must never interrupt room forfeit resolution
      }
    }
    room.turnStartedAtMs = null;
    const decisiveValidAnswers = getDecisiveValidAnswers(
      room.currentQuestion,
      room.usedAnswers
    );

    room.floors = [
      ...room.floors.filter((f) => f.level !== decisiveFloor),
      {
        level: decisiveFloor,
        status: 'failed',
        playerSlot: fallenPlayer.slot,
        playerName: fallenPlayer.name,
        team: fallenPlayer.team,
      },
    ];

    if (room.mode === 'versus') {
      fallenPlayer.outcomeStatus =
        reason === 'forfeit' ? 'forfeited' : 'eliminated';
      const winner =
        room.players.find((p) => p.id !== fallenPlayer.id) ?? fallenPlayer;
      winner.wins += 1;
      room.seriesMatchesPlayed += 1;
      room.phase = 'finished';

      this.pushFeedback(room, {
        type: reason === 'timeout' ? 'timeout' : 'forfeit',
        message:
          reason === 'timeout'
            ? `¡Se acabó el tiempo de ${fallenPlayer.name}! Victoria para ${winner.name}.`
            : `${fallenPlayer.name} se rindió. Victoria para ${winner.name}.`,
        actorName: fallenPlayer.name,
        actorSlot: fallenPlayer.slot,
      });

      const podium = [winner, fallenPlayer].map((p) => this.toPublicPlayer(p));
      room.result = {
        winnerPlayerId: winner.id,
        winnerName: winner.name,
        winnerSlot: winner.slot,
        winnerTeam: winner.team,
        finishReason: reason,
        decisiveFloor,
        decisivePrompt,
        decisiveTopicId,
        decisiveTopicName,
        decisiveValidAnswers,
        podium,
        totalFloorsCleared: room.floors.filter((f) => f.status === 'completed').length,
        totalTowersPlayed: 1,
        towerHistory: [],
      };
      this.broadcastState(room);
      this.emitMatchFinished(room, [winner, fallenPlayer], winner.id, reason);
      this.emitSnapshot(room);
      return;
    }

    // SUPERVIVENCIA MODE: Lose 1 life, lock tower, check remaining survivors
    fallenPlayer.lives = Math.max(0, fallenPlayer.lives - 1);
    const justEliminated = fallenPlayer.lives === 0;
    if (justEliminated && !fallenPlayer.eliminated) {
      fallenPlayer.eliminated = true;
      fallenPlayer.outcomeStatus =
        reason === 'forfeit' ? 'forfeited' : 'eliminated';
      room.eliminationCount += 1;
      fallenPlayer.eliminatedAtOrder = room.eliminationCount;
    }

    for (const p of room.players) {
      if (!p.eliminated && p.id !== fallenPlayer.id) {
        p.towersSurvived += 1;
      }
    }

    const floorsClearedInTower = room.floors.filter((f) => f.status === 'completed').length;
    const towerRecord: SurvivalTowerRecord = {
      roundNumber: room.roundNumber,
      topicId: decisiveTopicId,
      topicName: decisiveTopicName,
      floorsCleared: floorsClearedInTower,
      fallenPlayerSlot: fallenPlayer.slot,
      fallenPlayerName: fallenPlayer.name,
      fallenPlayerEliminated: justEliminated,
      fallenPlayerRemainingLives: fallenPlayer.lives,
      finishReason: reason,
      decisiveFloor,
      decisivePrompt,
      decisiveValidAnswers,
    };
    room.towerHistory.push(towerRecord);

    const living = room.players.filter((p) => !p.eliminated);
    if (living.length <= 1) {
      const winner = living[0] ?? fallenPlayer;
      winner.wins += 1;
      room.seriesMatchesPlayed += 1;
      room.phase = 'finished';

      const podium = [...room.players]
        .sort((a, b) => {
          if (!a.eliminated && b.eliminated) return -1;
          if (a.eliminated && !b.eliminated) return 1;
          const ordA = a.eliminatedAtOrder ?? Number.MAX_SAFE_INTEGER;
          const ordB = b.eliminatedAtOrder ?? Number.MAX_SAFE_INTEGER;
          if (ordA !== ordB) return ordB - ordA;
          if (a.score !== b.score) return b.score - a.score;
          return b.floorsCleared - a.floorsCleared;
        })
        .map((p) => this.toPublicPlayer(p));

      room.result = {
        winnerPlayerId: winner.id,
        winnerName: winner.name,
        winnerSlot: winner.slot,
        finishReason: reason,
        decisiveFloor,
        decisivePrompt,
        decisiveTopicId,
        decisiveTopicName,
        decisiveValidAnswers,
        podium,
        totalFloorsCleared: room.players.reduce((acc, p) => acc + p.floorsCleared, 0),
        totalTowersPlayed: room.towerHistory.length,
        towerHistory: [...room.towerHistory],
      };

      this.pushFeedback(room, {
        type: 'life-lost',
        message: `¡${fallenPlayer.name} quedó eliminado! ${winner.name} gana Supervivencia.`,
        actorName: fallenPlayer.name,
        actorSlot: fallenPlayer.slot,
      });
      this.broadcastState(room);
      const rankedInternal = [
        ...[...room.players].sort((a, b) => {
          if (!a.eliminated && b.eliminated) return -1;
          if (a.eliminated && !b.eliminated) return 1;
          const ordA = a.eliminatedAtOrder ?? Number.MAX_SAFE_INTEGER;
          const ordB = b.eliminatedAtOrder ?? Number.MAX_SAFE_INTEGER;
          if (ordA !== ordB) return ordB - ordA;
          if (a.score !== b.score) return b.score - a.score;
          return b.floorsCleared - a.floorsCleared;
        }),
        ...(room.departedPlayers ?? []),
      ];
      this.emitMatchFinished(room, rankedInternal, winner.id, reason);
      this.emitSnapshot(room);
      return;
    }

    // More than 1 survivor left -> show impact for 1.6s, then spin roulette for next tower
    const nextPlayer = this.findNextLivingPlayer(room, fallenPlayer.id);
    room.activePlayerId = nextPlayer?.id ?? living[0].id;
    const notice = justEliminated
      ? `${fallenPlayer.name} perdió su última vida y quedó ELIMINADO en ${decisiveTopicName}.`
      : `${fallenPlayer.name} perdió 1 vida en ${decisiveTopicName} (le quedan ${fallenPlayer.lives}).`;

    this.pushFeedback(room, {
      type: 'life-lost',
      message: notice,
      actorName: fallenPlayer.name,
      actorSlot: fallenPlayer.slot,
    });
    this.broadcastState(room);

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      if (!this.rooms.has(room.code) || room.phase !== 'playing') return;
      this.triggerRouletteRound(room, notice);
    }, 1600);
  }

  private findNextLivingPlayer(
    room: InternalRoom,
    currentPlayerId: string
  ): InternalPlayer | null {
    const idx = room.players.findIndex((p) => p.id === currentPlayerId);
    const total = room.players.length;
    if (total === 0) return null;
    for (let offset = 1; offset <= total; offset += 1) {
      const candidate = room.players[(Math.max(0, idx) + offset) % total];
      if (!candidate.eliminated) {
        return candidate;
      }
    }
    return null;
  }

  private removePlayerFromRoom(
    room: InternalRoom,
    playerId: string,
    explicitLeave: boolean
  ): void {
    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx < 0) return;
    const [removed] = room.players.splice(idx, 1);
    if (removed.disconnectTimer) clearTimeout(removed.disconnectTimer);
    if (removed.socket) {
      this.socketMembership.delete(removed.socket);
    }

    if (room.players.length === 0) {
      this.clearRoomTimers(room);
      room.prepareSeq += 1;
      room.versusEngine?.dispose();
      room.versusEngine = null;
      room.towerRushEngine?.dispose();
      room.towerRushEngine = null;
      room.captainOtakuEngine?.closeMatch();
      room.captainOtakuEngine = null;
      this.rooms.delete(room.code);
      this.notifyDirectoryChange(room.mode, room.visibility === 'public');
      this.emitRoomClosed(
        room.code,
        room.phase === 'finished' ? 'finished' : 'expired',
        'Todos los jugadores salieron de la sala.',
        room.mode
      );
      return;
    }

    // Reassign host if host left
    if (room.hostPlayerId === playerId) {
      const nextHost =
        room.players.find((p) => p.connected) ?? room.players[0];
      nextHost.isHost = true;
      room.hostPlayerId = nextHost.id;
      room.versusEngine?.syncHost(nextHost.id);
      room.towerRushEngine?.syncHost(nextHost.id);
    }

    if (room.mode === 'versus' && room.versusEngine && room.phase !== 'lobby') {
      room.versusEngine.handlePlayerLeave(playerId);
      room.lastActivityAt = Date.now();
      return;
    }

    if (room.mode === 'tower-rush' && room.towerRushEngine && room.phase !== 'lobby') {
      room.towerRushEngine.handlePlayerLeave(playerId);
      room.lastActivityAt = Date.now();
      return;
    }

    if (room.mode === 'capitan-otaku' && room.captainOtakuEngine && room.phase !== 'lobby') {
      void this.runCaptainSerialized(room, async () => {
        const engine = room.captainOtakuEngine;
        if (!engine) return;
        engine.markPlayerLeft(playerId, Date.now());
        room.lastActivityAt = Date.now();
        await this.syncCaptainTimersAndPersistence(room);
        this.broadcastState(room);
      });
      return;
    }

    if (
      (room.mode === 'versus' || room.mode === 'tower-rush') &&
      (room.phase === 'roulette' || room.phase === 'preparing') &&
      !room.versusEngine &&
      !room.towerRushEngine
    ) {
      if (room.players.length >= 2) {
        this.rebalanceSlotsAndTeams(room);
      } else {
        this.clearRoomTimers(room);
        room.prepareSeq += 1;
        room.roulette = null;
        room.phase = 'lobby';
        this.rebalanceSlotsAndTeams(room);
      }
      room.lastActivityAt = Date.now();
      this.broadcastState(room);
      this.emitSnapshot(room);
      this.notifyDirectoryChange(room.mode, room.visibility === 'public');
      return;
    }

    let finishedByLeave: { winner: InternalPlayer; ordered: InternalPlayer[] } | null = null;
    if (room.phase === 'lobby') {
      this.rebalanceSlotsAndTeams(room);
      this.notifyDirectoryChange(room.mode, room.visibility === 'public');
    } else if (
      (room.phase === 'playing' || room.phase === 'intro' || room.phase === 'roulette') &&
      explicitLeave
    ) {
      // If active player explicitly leaves mid-match, treat as forfeit so the room doesn't stall
      removed.outcomeStatus = 'disconnected';
      if (room.mode === 'survival') {
        (room.departedPlayers ??= []).push(removed);
      }
      if (room.mode === 'versus' || room.players.filter((p) => !p.eliminated).length <= 1) {
        const winner = room.players.find((p) => !p.eliminated) ?? room.players[0];
        this.clearRoomTimers(room);
        winner.wins += 1;
        room.seriesMatchesPlayed += 1;
        room.phase = 'finished';
        room.introEndsAt = null;
        room.remainingMsWhileValidating = null;
        room.result = {
          winnerPlayerId: winner.id,
          winnerName: winner.name,
          winnerSlot: winner.slot,
          winnerTeam: winner.team,
          finishReason: 'disconnect',
          decisiveFloor: room.activeFloorNumber,
          decisivePrompt: room.currentQuestion?.prompt ?? '',
          decisiveTopicId: room.currentTopicId ?? 'naruto',
          decisiveTopicName: room.currentTopicName ?? 'Anime',
          decisiveValidAnswers: getDecisiveValidAnswers(
            room.currentQuestion,
            room.usedAnswers
          ),
          podium: [winner, removed].map((p) => this.toPublicPlayer(p)),
          totalFloorsCleared: room.floors.filter((f) => f.status === 'completed').length,
          totalTowersPlayed: Math.max(1, room.towerHistory.length),
          towerHistory: [...room.towerHistory],
        };
        finishedByLeave = {
          winner,
          ordered: [
            winner,
            ...room.players.filter((p) => p.id !== winner.id),
            ...(room.departedPlayers ?? []),
          ],
        };
      } else if (room.activePlayerId === playerId) {
        const nextLiving = room.players.find((p) => !p.eliminated);
        room.activePlayerId = nextLiving?.id ?? null;
        if (room.phase === 'playing') {
          this.startTurnTimer(room);
        }
      }
    }

    room.lastActivityAt = Date.now();
    this.broadcastState(room);
    if (finishedByLeave) {
      this.emitMatchFinished(
        room,
        finishedByLeave.ordered,
        finishedByLeave.winner.id,
        'disconnect'
      );
    }
    this.emitSnapshot(room);
  }

  private rebalanceSlotsAndTeams(room: InternalRoom): void {
    room.players.forEach((p, idx) => {
      p.slot = idx as SurvivalSeatSlot;
      p.team = undefined;
    });
  }

  private pruneInactivePlayersForLobby(room: InternalRoom): void {
    const kept: InternalPlayer[] = [];
    for (const p of room.players) {
      if (!p.connected) {
        if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
        if (p.socket) {
          this.socketMembership.delete(p.socket);
        }
      } else {
        kept.push(p);
      }
    }
    room.players = kept;
    if (room.players.length > 0 && !room.players.some((p) => p.id === room.hostPlayerId)) {
      room.players[0].isHost = true;
      room.hostPlayerId = room.players[0].id;
    }
  }

  private findFreeSlot(room: InternalRoom): SurvivalSeatSlot {
    const taken = new Set(room.players.map((p) => p.slot));
    for (const slot of [0, 1, 2, 3] as const) {
      if (!taken.has(slot)) return slot;
    }
    return 0;
  }

  private authenticatePlayer(
    rawCode: string,
    playerId: string,
    playerToken: string,
    socket: RoomSocketLike
  ): { room: InternalRoom; player: InternalPlayer } | null {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      this.send(socket, {
        type: 'room:error',
        code: 'NOT_FOUND',
        message: 'La sala ya no existe.',
      });
      return null;
    }
    const player = room.players.find((p) => p.id === playerId);
    if (
      !player ||
      !safeTokenEquals(player.token, playerToken) ||
      player.socket !== socket
    ) {
      this.send(socket, {
        type: 'room:error',
        code: 'UNAUTHORIZED',
        message: 'Sesión no autorizada en esta sala.',
      });
      return null;
    }
    return { room, player };
  }

  private detachSocketIfNeeded(socket: RoomSocketLike): void {
    const existing = this.socketMembership.get(socket);
    if (!existing) return;
    const room = this.rooms.get(existing.code);
    if (room) {
      this.removePlayerFromRoom(room, existing.playerId, true);
    } else {
      this.socketMembership.delete(socket);
    }
  }

  private pushFeedback(
    room: InternalRoom,
    entry: Omit<OnlineRoomFeedback, 'id'>
  ): void {
    room.feedbackCounter += 1;
    room.feedback = {
      id: room.feedbackCounter,
      ...entry,
    };
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    // Always stay strictly within ROOM_CODE_ALPHABET so isValidRoomCode passes
    let fallback = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      fallback += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    return fallback;
  }

  private clearRoomTimers(room: InternalRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    if (room.captainTurnTimer) {
      clearTimeout(room.captainTurnTimer);
      room.captainTurnTimer = null;
    }
    this.clearCaptainRevealTimer(room);
    for (const player of room.players) {
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }
    }
  }

  private cleanupIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = room.players.some((p) => p.connected);
      const idleMs = now - room.lastActivityAt;
      if ((!anyConnected && idleMs > 5 * 60 * 1000) || idleMs > IDLE_ROOM_TTL_MS) {
        for (const player of room.players) {
          if (player.socket) {
            this.socketMembership.delete(player.socket);
            this.send(player.socket, {
              type: 'room:error',
              code: 'ROOM_EXPIRED',
              message: 'La sala expiró por inactividad.',
            });
            player.socket = null;
          }
        }
        this.clearRoomTimers(room);
        room.prepareSeq += 1;
        room.versusEngine?.dispose();
        room.versusEngine = null;
        room.towerRushEngine?.dispose();
        room.towerRushEngine = null;
        this.rooms.delete(code);
        this.notifyDirectoryChange(room.mode, room.visibility === 'public');
        this.emitRoomClosed(code, 'expired', 'La sala expiró por inactividad.', room.mode);
      }
    }
  }

  private emitSnapshot(room: InternalRoom): void {
    // Tower Rush v1 and Capitán Otaku v1 are isolated from room_snapshots
    if (room.mode === 'tower-rush' || room.mode === 'capitan-otaku') return;
    const hook = this.options.persistenceHooks?.onSnapshot;
    if (!hook) return;
    const host = room.players.find((p) => p.id === room.hostPlayerId);
    const status =
      room.phase === 'lobby'
        ? 'lobby'
        : room.phase === 'finished'
          ? 'finished'
          : 'active';

    const snapshot: UpsertRoomSnapshotInput = {
      roomCode: room.code,
      roomId: room.roomId,
      mode: room.mode,
      status,
      phase: room.phase,
      hostLabel: host?.name ?? 'Anfitrión',
      hostPlayerId: host?.accountPlayerId ?? null,
      currentTopicId: room.currentTopicId,
      currentTopicName: room.currentTopicName,
      roundNumber: room.roundNumber,
      seriesMatchesPlayed: room.seriesMatchesPlayed,
      playerCount: room.players.length,
      stateSummary: {
        activeFloorNumber:
          room.mode === 'versus' && room.versusEngine
            ? room.versusEngine.getCurrentFloor()
            : room.activeFloorNumber,
        topicMode: room.topicMode,
        initialLives: room.initialLives,
        players: room.players.map((p) => ({
          slot: p.slot,
          name: p.name,
          score: p.score,
          floorsCleared: p.floorsCleared,
          wins: p.wins,
          eliminated: p.eliminated,
          authenticated: Boolean(p.accountPlayerId),
        })),
      },
      expiresAt: new Date(Date.now() + IDLE_ROOM_TTL_MS).toISOString(),
      interruptedReason: null,
    };

    try {
      void Promise.resolve(hook(snapshot)).catch((error) => {
        logServerWarn('Room snapshot persistence failed', error);
      });
    } catch (error) {
      logServerWarn('Room snapshot persistence failed', error);
    }
  }

  private emitRoomClosed(
    roomCode: string,
    status: 'expired' | 'finished',
    reason?: string,
    mode?: OnlineRoomMode
  ): void {
    if (mode === 'tower-rush') return;
    const hook = this.options.persistenceHooks?.onRoomClosed;
    if (!hook) return;
    try {
      void Promise.resolve(hook(roomCode, status, reason)).catch((error) => {
        logServerWarn('Room close persistence failed', error);
      });
    } catch (error) {
      logServerWarn('Room close persistence failed', error);
    }
  }

  private emitMatchFinished(
    room: InternalRoom,
    orderedPlayers: InternalPlayer[],
    winnerId: string,
    finishReason: 'timeout' | 'forfeit' | 'disconnect'
  ): void {
    if (room.mode === 'tower-rush') return;
    const hook = this.options.persistenceHooks?.onMatchFinished;
    if (!hook) return;

    const finishedMs = Date.now();
    const startedMs = room.matchStartedAt ?? finishedMs;
    const topicId = room.currentTopicId ?? room.selectedTopicId ?? 'naruto';
    const topicName =
      room.currentTopicName ?? getTopicById(topicId)?.name ?? 'Anime';
    const totalFloorsCleared = orderedPlayers.reduce(
      (sum, p) => sum + (Number.isFinite(p.floorsCleared) ? p.floorsCleared : 0),
      0
    );

    const payload: ServerVerifiedMatchInput = {
      idempotencyKey: `online:${room.roomId}:m${room.seriesMatchesPlayed}`,
      mode: room.mode === 'survival' ? 'survival' : 'versus',
      topicId,
      topicName,
      roomCode: room.code,
      totalFloorsCleared,
      durationMs: Math.max(0, finishedMs - startedMs),
      validRounds: room.roundNumber,
      isTie: false,
      startedAt: new Date(startedMs).toISOString(),
      finishedAt: new Date(finishedMs).toISOString(),
      metadata: {
        finishReason,
        decisiveFloor: room.activeFloorNumber,
        roundNumber: room.roundNumber,
        seriesMatchesPlayed: room.seriesMatchesPlayed,
      },
      participants: orderedPlayers.map((p, idx) => ({
        playerId: p.accountPlayerId,
        seatIndex: p.slot,
        displayLabel: p.name,
        score: p.score,
        correctAnswers: p.correctAnswers,
        totalAnswers: Math.max(
          p.correctAnswers,
          p.correctAnswers + p.wrongAttempts + (p.id === winnerId ? 0 : 1)
        ),
        maxStreak: p.bestStreak,
        floorReached: p.floorsCleared,
        placement: idx + 1,
        won: p.id === winnerId,
        completedTower: false,
        rankLabel: p.id === winnerId ? 'Campeón Online' : `Puesto #${idx + 1}`,
        outcomeStatus: p.outcomeStatus,
      })),
    };

    try {
      void Promise.resolve(hook(payload)).catch((error) => {
        logServerWarn('Verified online match persistence failed', error);
      });
    } catch (error) {
      logServerWarn('Verified online match persistence failed', error);
    }
  }

  private toPublicPlayer(p: InternalPlayer): OnlineRoomPlayer {
    return {
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatarId: p.avatarId,
      isHost: p.isHost,
      connected: p.connected,
      team: p.team,
      lives: p.lives,
      maxLives: p.maxLives,
      eliminated: p.eliminated,
      eliminatedAtOrder: p.eliminatedAtOrder,
      floorsCleared: p.floorsCleared,
      score: p.score,
      fastestSeconds: p.fastestSeconds,
      towersSurvived: p.towersSurvived,
      wins: p.wins,
    };
  }

  private buildVisibleFloors(room: InternalRoom): OnlineRoomFloor[] {
    const activeFloor = Math.max(1, room.activeFloorNumber);
    const windowStart = Math.max(1, activeFloor - 4);
    const floorMap = new Map(room.floors.map((f) => [f.level, f]));
    const activePlayer = room.players.find((p) => p.id === room.activePlayerId);

    return Array.from({ length: TOTAL_TOWER_LEVELS }, (_, idx) => {
      const level = windowStart + idx;
      const done = floorMap.get(level);
      if (done) return done;
      if (
        room.phase === 'playing' &&
        level === activeFloor &&
        !room.isTransitioning
      ) {
        return {
          level,
          status: 'active',
          playerSlot: activePlayer?.slot,
          playerName: activePlayer?.name,
          team: activePlayer?.team,
        };
      }
      return { level, status: 'locked' };
    });
  }

  private serializeRoom(
    room: InternalRoom,
    viewerPlayerId?: string
  ): OnlineRoomState {
    const currentQuestion = room.currentQuestion
      ? {
          level: room.currentQuestion.level,
          difficulty:
            room.currentQuestion.difficulty ??
            getDifficultyForLevel(room.currentQuestion.level),
          prompt: room.currentQuestion.prompt,
          trapTier:
            room.currentQuestion.trapTier ??
            getInfiniteTrapTier(room.currentQuestion.level),
        }
      : null;

    const publicPlayers = room.players.map((p) => this.toPublicPlayer(p));
    const versusPublic = room.versusEngine
      ? room.versusEngine.serialize(publicPlayers)
      : null;
    const towerRushPublic =
      room.mode === 'tower-rush' && room.towerRushEngine
        ? room.towerRushEngine.serializeForPlayer(viewerPlayerId ?? '')
        : null;
    const captainOtakuRaw =
      room.mode === 'capitan-otaku' && room.captainOtakuEngine
        ? room.captainOtakuEngine.getPublicState()
        : null;
    const captainOtakuPublic = captainOtakuRaw
      ? {
          ...captainOtakuRaw,
          turnOrderPlayerIds: [...captainOtakuRaw.turnOrderPlayerIds],
          players: captainOtakuRaw.players.map((p) => ({ ...p })),
          reveal: captainOtakuRaw.reveal
            ? {
                ...captainOtakuRaw.reveal,
                pointsDeltaByPlayerId: { ...captainOtakuRaw.reveal.pointsDeltaByPlayerId },
                rolesByPlayerId: { ...captainOtakuRaw.reveal.rolesByPlayerId },
              }
            : null,
          podium: captainOtakuRaw.podium.map((e) => ({ ...e })),
          winnerIds: [...captainOtakuRaw.winnerIds],
        }
      : null;

    let effectivePhase: OnlineRoomPhase = room.phase;
    if (room.mode === 'versus' && versusPublic) {
      if (versusPublic.matchPhase === 'lobby') effectivePhase = 'lobby';
      else if (versusPublic.matchPhase === 'intro') effectivePhase = 'intro';
      else if (versusPublic.matchPhase === 'podium' || versusPublic.matchPhase === 'closed') {
        effectivePhase = 'finished';
      } else {
        effectivePhase = 'playing';
      }
    } else if (room.mode === 'tower-rush' && towerRushPublic) {
      if (towerRushPublic.matchPhase === 'intro') effectivePhase = 'intro';
      else if (towerRushPublic.matchPhase === 'podium' || towerRushPublic.matchPhase === 'closed') {
        effectivePhase = 'finished';
      } else {
        effectivePhase = 'playing';
      }
    } else if (room.mode === 'capitan-otaku' && captainOtakuPublic) {
      if (captainOtakuPublic.phase === 'waiting') {
        effectivePhase = room.phase === 'intro' ? 'intro' : 'lobby';
      } else if (captainOtakuPublic.phase === 'podium' || captainOtakuPublic.phase === 'closed') {
        effectivePhase = 'finished';
      } else {
        effectivePhase = 'playing';
      }
    }

    return {
      code: room.code,
      mode: room.mode,
      visibility: room.visibility,
      phase: effectivePhase,
      serverNow: Date.now(),
      hostPlayerId: room.hostPlayerId,
      topicMode: room.topicMode,
      selectedTopicId: room.selectedTopicId,
      selectedTowerId: room.selectedTowerId,
      towerFloors: room.towerFloors,
      captainWinMode: room.captainWinMode,
      captainRounds: room.captainRounds,
      captainTargetScore: room.captainTargetScore,
      captainTurnSeconds: room.captainTurnSeconds,
      poolFilter: room.poolFilter,
      initialLives: room.initialLives,
      roundNumber: versusPublic ? versusPublic.roundId : room.roundNumber,
      seriesMatchesPlayed: room.seriesMatchesPlayed,
      players: publicPlayers,
      activePlayerId: room.activePlayerId,
      activeFloorNumber: versusPublic ? versusPublic.currentFloor : room.activeFloorNumber,
      currentTopicId: room.currentTopicId,
      currentTopicName: room.currentTopicName,
      currentQuestion: room.mode === 'tower-rush' ? null : currentQuestion,
      turnEndsAt: room.turnEndsAt,
      pausedRemainingMs: room.isValidating ? room.remainingMsWhileValidating : null,
      introEndsAt: versusPublic
        ? versusPublic.introEndsAt
        : towerRushPublic
          ? towerRushPublic.introEndsAt
          : room.introEndsAt,
      introSource: room.introSource,
      isValidating: room.isValidating,
      ascendingLevel: room.ascendingLevel,
      floors: this.buildVisibleFloors(room),
      usedAnswers: versusPublic ? versusPublic.globalUsedAnswers : [...room.publicUsedAnswers],
      feedback: room.feedback,
      roulette: room.roulette,
      result: room.versusEngine
        ? room.versusEngine.getResult()
        : room.towerRushEngine
          ? room.towerRushEngine.getResult()
          : room.result,
      versus: versusPublic,
      towerRush: towerRushPublic,
      captainOtaku: captainOtakuPublic,
    };
  }

  private async prepareAndStartTowerRushMatch(
    room: InternalRoom,
    topic: TopicDefinition,
    source: 'manual' | 'roulette',
    explicitPlayers?: TowerRushMatchInitPlayer[]
  ): Promise<void> {
    this.clearRoomTimers(room);
    if (room.towerRushEngine) {
      room.towerRushEngine.dispose();
      room.towerRushEngine = null;
    }

    room.prepareSeq += 1;
    const capturedPrepareSeq = room.prepareSeq;

    room.phase = 'preparing';
    room.currentTopicId = topic.id;
    room.currentTopicName = topic.name;
    if (!room.towerOverriddenByHost) {
      room.selectedTowerId = getDefaultTowerIdForTopic(topic.id);
    }
    room.roulette = null;
    room.introSource = source;
    room.activePlayerId = null;
    room.result = null;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);

    const prepResult = await prepareTowerRushSequence({
      topicId: topic.id,
      totalFloors: room.towerFloors,
      recentPrompts: room.recentPromptsByTopic.get(topic.id) ?? [],
      useAi: this.options.useAi,
      aiQuestionBankIndex: this.options.aiQuestionBankIndex,
      generateInfiniteNext: this.options.generateInfiniteNext,
    });

    if (
      !this.rooms.has(room.code) ||
      room.prepareSeq !== capturedPrepareSeq ||
      room.mode !== 'tower-rush'
    ) {
      return;
    }

    if (!prepResult.ok) {
      room.phase = 'lobby';
      room.currentTopicId = null;
      room.currentTopicName = null;
      room.introSource = null;
      room.lastActivityAt = Date.now();
      for (const p of room.players) {
        if (p.socket) {
          this.send(p.socket, {
            type: 'room:error',
            code: prepResult.code,
            message: prepResult.message,
          });
        }
      }
      this.broadcastState(room);
      return;
    }

    if (room.players.length < 2) {
      room.phase = 'lobby';
      room.currentTopicId = null;
      room.currentTopicName = null;
      room.introSource = null;
      room.lastActivityAt = Date.now();
      this.broadcastState(room);
      return;
    }

    room.matchStartedAt = Date.now();
    room.departedPlayers = [];

    const engine = new TowerRushMatchEngine({
      topicId: topic.id,
      topicName: topic.name,
      totalFloors: room.towerFloors,
      questions: prepResult.questions,
      introDurationMs: this.options.introDurationMs ?? 7_220,
      floorDurationMs: this.options.towerRushFloorDurationMs,
      maxLatencyCompensationMs: this.options.towerRushMaxLatencyCompensationMs,
      getDynamicAliasesForTopic: this.options.getDynamicAliasesForTopic,
      validateAnswer: this.options.validateAnswer,
      callbacks: {
        onPrivatePlayerMessage: (playerId, message) => {
          const target = room.players.find((p) => p.id === playerId);
          if (target?.socket) {
            this.send(target.socket, message);
          }
        },
        onStateChanged: () => {
          if (!this.rooms.has(room.code)) return;
          const trPhase = engine.getPhase();
          if (trPhase === 'intro') room.phase = 'intro';
          else if (trPhase === 'podium' || trPhase === 'closed') room.phase = 'finished';
          else room.phase = 'playing';

          for (const tp of engine.getPlayers()) {
            const rp = room.players.find((p) => p.id === tp.id);
            if (rp) {
              rp.wins = tp.wins;
              rp.floorsCleared = tp.floorsCompletedByAnswer;
              rp.score = tp.floorsCompletedByAnswer * 100;
            }
          }
          room.lastActivityAt = Date.now();
          this.broadcastState(room);
        },
        onMatchFinished: () => {
          if (!this.rooms.has(room.code)) return;
          room.seriesMatchesPlayed += 1;
          room.phase = 'finished';
          room.result = engine.getResult();
          // Tower Rush v1 intentionally does NOT call persistenceHooks.onMatchFinished
        },
        onRequestRematch: (acceptedPlayers) => {
          if (!this.rooms.has(room.code)) return;
          if (room.currentTopicId) {
            room.recentPromptsByTopic.set(
              room.currentTopicId,
              engine.getRecentPrompts()
            );
          }
          room.towerRushEngine?.dispose();
          room.towerRushEngine = null;
          room.result = null;
          const rematchTopic = getTopicById(topic.id) ?? topic;
          void this.prepareAndStartTowerRushMatch(
            room,
            rematchTopic,
            room.introSource ?? 'manual',
            acceptedPlayers
          );
        },
        onKickNonRematchPlayers: (playerIds, reason) => {
          const kickSet = new Set(playerIds);
          const remaining: InternalPlayer[] = [];
          for (const p of room.players) {
            if (kickSet.has(p.id)) {
              if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
              if (p.socket) {
                this.socketMembership.delete(p.socket);
                this.send(p.socket, { type: 'room:kicked', reason });
              }
            } else {
              remaining.push(p);
            }
          }
          room.players = remaining;
          this.rebalanceSlotsAndTeams(room);
        },
        onHostChanged: (newHostPlayerId) => {
          room.hostPlayerId = newHostPlayerId;
          for (const p of room.players) {
            p.isHost = p.id === newHostPlayerId;
          }
        },
        onReturnToLobby: () => {
          if (!this.rooms.has(room.code)) return;
          if (room.towerRushEngine && room.currentTopicId) {
            room.recentPromptsByTopic.set(
              room.currentTopicId,
              room.towerRushEngine.getRecentPrompts()
            );
          }
          room.towerRushEngine?.dispose();
          room.towerRushEngine = null;
          this.pruneInactivePlayersForLobby(room);
          if (room.players.length === 0) {
            this.clearRoomTimers(room);
            this.rooms.delete(room.code);
            this.emitRoomClosed(
              room.code,
              'finished',
              'Todos los jugadores salieron de la sala.',
              room.mode
            );
            return;
          }
          room.phase = 'lobby';
          room.result = null;
          this.rebalanceSlotsAndTeams(room);
          this.broadcastState(room);
        },
        onRoomClosed: (reason) => {
          if (!this.rooms.has(room.code)) return;
          this.clearRoomTimers(room);
          room.towerRushEngine?.dispose();
          room.towerRushEngine = null;
          this.rooms.delete(room.code);
          this.emitRoomClosed(room.code, 'finished', reason, room.mode);
        },
      },
    });

    room.towerRushEngine = engine;
    const initList: TowerRushMatchInitPlayer[] =
      explicitPlayers ??
      room.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        name: p.name,
        avatarId: p.avatarId,
        isHost: p.isHost,
        connected: p.connected,
        accountPlayerId: p.accountPlayerId,
        wins: p.wins,
      }));
    engine.startMatch(initList);
  }

  private startVersusEngineMatch(
    room: InternalRoom,
    topic: TopicDefinition,
    source: 'manual' | 'roulette'
  ): void {
    this.clearRoomTimers(room);
    if (room.versusEngine) {
      room.versusEngine.dispose();
    }
    room.currentTopicId = topic.id;
    room.currentTopicName = topic.name;
    if (!room.towerOverriddenByHost) {
      room.selectedTowerId = getDefaultTowerIdForTopic(topic.id);
    }
    room.roulette = null;
    room.introSource = source;
    room.activePlayerId = null;
    room.matchStartedAt = Date.now();
    room.departedPlayers = [];

    const engine = new VersusMatchEngine({
      topicId: topic.id,
      topicName: topic.name,
      useAi: room.tournamentContext ? false : this.options.useAi,
      recentPrompts: room.recentPromptsByTopic.get(topic.id) ?? [],
      introDurationMs: this.options.introDurationMs ?? 7_220,
      roundDurationMs: this.options.versusRoundDurationMs,
      revealDurationMs: this.options.versusRevealDurationMs,
      rematchDurationMs: this.options.versusRematchDurationMs,
      maxLatencyCompensationMs: this.options.versusMaxLatencyCompensationMs,
      maxSuddenDeathRounds: room.tournamentContext ? null : undefined,
      matchKey: `online:${room.roomId}:s${room.seriesMatchesPlayed}`,
      getDynamicAliasesForTopic: this.options.getDynamicAliasesForTopic,
      onQuestionAnalytics: this.options.onQuestionAnalytics,
      onPlayerQuestion: this.options.onPlayerQuestion,
      validateAnswer: this.options.validateAnswer,
      generateInfiniteNext: this.options.generateInfiniteNext,
      aiQuestionBankIndex: this.options.aiQuestionBankIndex,
      onAiBankQuestionServed: this.options.onAiBankQuestionServed,
      questionQueue: room.tournamentContext
        ? new VersusInfiniteQuestionQueue({
            topicId: topic.id,
            useAi: false,
            preloadedQuestions: room.tournamentContext.preloadedQuestions,
            tournamentRoundSeed: room.tournamentContext.roundSeed,
          })
        : this.options.versusQuestionQueue,
      callbacks: {
        onMatchStarted: () => {
          room.matchStartedAt = Date.now();
    room.departedPlayers = [];
        },
        onPrivatePlayerMessage: (playerId, message) => {
          const target = room.players.find((p) => p.id === playerId);
          if (target?.socket) {
            this.send(target.socket, message);
          }
        },
        onStateChanged: () => {
          if (!this.rooms.has(room.code)) return;
          const vPhase = engine.getPhase();
          if (vPhase === 'intro') room.phase = 'intro';
          else if (vPhase === 'podium' || vPhase === 'closed') room.phase = 'finished';
          else if (vPhase === 'lobby') room.phase = 'lobby';
          else room.phase = 'playing';

          // Sync wins/scores back to room.players for lobby/summary consistency
          for (const vp of engine.getPlayers()) {
            const rp = room.players.find((p) => p.id === vp.id);
            if (rp) {
              rp.wins = vp.wins;
              rp.score = vp.score;
              rp.floorsCleared = Math.max(0, vp.currentFloor - 1);
            }
          }
          room.lastActivityAt = Date.now();
          this.broadcastState(room);
          this.emitSnapshot(room);
        },
        onMatchFinished: ({
          orderedPlayers,
          winnerId,
          isTie,
          finishReason,
          decisiveFloor,
          roundNumber,
        }) => {
          if (!this.rooms.has(room.code)) return;
          room.seriesMatchesPlayed += 1;
          room.phase = 'finished';
          room.result = engine.getResult();
          this.emitVersusMatchFinished(
            room,
            orderedPlayers,
            winnerId,
            isTie,
            finishReason,
            decisiveFloor,
            roundNumber
          );
          if (room.tournamentContext?.onMatchFinished) {
            const winnerPlayer = winnerId
              ? room.players.find((p) => p.id === winnerId)
              : undefined;
            const loserPlayer = winnerId
              ? room.players.find((p) => p.id !== winnerId)
              : undefined;
            room.tournamentContext.onMatchFinished({
              tournamentId: room.tournamentContext.tournamentId,
              matchId: room.tournamentContext.matchId,
              roundNumber: room.tournamentContext.roundNumber,
              isTie,
              winnerAccountPlayerId: winnerPlayer?.accountPlayerId ?? null,
              loserAccountPlayerId: loserPlayer?.accountPlayerId ?? null,
              finishReason: finishReason === 'forfeit' ? 'forfeit' : 'versus_win',
            });
          }
          this.emitSnapshot(room);
        },
        onKickNonRematchPlayers: (playerIds, reason) => {
          const kickSet = new Set(playerIds);
          const remaining: InternalPlayer[] = [];
          for (const p of room.players) {
            if (kickSet.has(p.id)) {
              if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
              if (p.socket) {
                this.socketMembership.delete(p.socket);
                this.send(p.socket, { type: 'room:kicked', reason });
              }
            } else {
              remaining.push(p);
            }
          }
          room.players = remaining;
          this.rebalanceSlotsAndTeams(room);
        },
        onHostChanged: (newHostPlayerId) => {
          room.hostPlayerId = newHostPlayerId;
          for (const p of room.players) {
            p.isHost = p.id === newHostPlayerId;
          }
        },
        onReturnToLobby: () => {
          if (!this.rooms.has(room.code)) return;
          if (room.versusEngine && room.currentTopicId) {
            room.recentPromptsByTopic.set(
              room.currentTopicId,
              room.versusEngine.getRecentPrompts()
            );
          }
          room.versusEngine?.dispose();
          room.versusEngine = null;
          this.pruneInactivePlayersForLobby(room);
          if (room.players.length === 0) {
            this.clearRoomTimers(room);
            this.rooms.delete(room.code);
            this.emitRoomClosed(room.code, 'finished', 'Todos los jugadores salieron de la sala.');
            return;
          }
          room.phase = 'lobby';
          room.result = null;
          this.rebalanceSlotsAndTeams(room);
          this.broadcastState(room);
          this.emitSnapshot(room);
        },
        onRoomClosed: (reason) => {
          if (!this.rooms.has(room.code)) return;
          this.clearRoomTimers(room);
          room.versusEngine?.dispose();
          room.versusEngine = null;
          this.rooms.delete(room.code);
          this.emitRoomClosed(room.code, 'finished', reason);
        },
      },
    });

    room.versusEngine = engine;
    engine.startMatch(
      room.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        name: p.name,
        avatarId: p.avatarId,
        isHost: p.isHost,
        connected: p.connected,
        accountPlayerId: p.accountPlayerId,
        wins: p.wins,
      })),
      topic.id,
      topic.name
    );
  }

  private emitVersusMatchFinished(
    room: InternalRoom,
    orderedPlayers: ReturnType<VersusMatchEngine['getPlayers']>,
    winnerId: string | null,
    isTie: boolean,
    finishReason: 'elimination' | 'tie' | 'forfeit' | 'disconnect',
    decisiveFloor: number,
    roundNumber: number
  ): void {
    const hook = this.options.persistenceHooks?.onMatchFinished;
    if (!hook) return;

    const finishedMs = Date.now();
    const startedMs = room.matchStartedAt ?? finishedMs;
    const topicId = room.currentTopicId ?? room.selectedTopicId ?? 'naruto';
    const topicName =
      room.currentTopicName ?? getTopicById(topicId)?.name ?? 'Anime';
    const totalFloorsCleared = orderedPlayers.reduce(
      (sum, p) => sum + Math.max(0, p.currentFloor - 1),
      0
    );

    const payload: ServerVerifiedMatchInput = {
      idempotencyKey: `online:${room.roomId}:m${room.seriesMatchesPlayed}`,
      mode: 'versus',
      topicId,
      topicName,
      roomCode: room.code,
      totalFloorsCleared,
      durationMs: Math.max(0, finishedMs - startedMs),
      validRounds: roundNumber,
      isTie,
      startedAt: new Date(startedMs).toISOString(),
      finishedAt: new Date(finishedMs).toISOString(),
      metadata: {
        finishReason,
        decisiveFloor,
        roundNumber,
        seriesMatchesPlayed: room.seriesMatchesPlayed,
        isTie,
        winnerId,
      },
      participants: orderedPlayers.map((p) => {
        const placement = p.placement ?? orderedPlayers.length;
        const won = Boolean(p.won && !isTie && winnerId === p.id);
        return {
          playerId: p.accountPlayerId,
          seatIndex: p.slot,
          displayLabel: p.name,
          score: p.score,
          correctAnswers: p.correctAnswers,
          totalAnswers: Math.max(p.correctAnswers, p.correctAnswers + p.wrongAttempts),
          maxStreak: p.bestStreak,
          floorReached: Math.max(0, p.currentFloor - 1),
          placement,
          won,
          completedTower: false,
          rankLabel: won
            ? 'Campeón Online'
            : isTie && placement === 1
              ? 'Empate #1'
              : `Puesto #${placement}`,
          outcomeStatus: p.outcomeStatus,
        };
      }),
    };

    try {
      void Promise.resolve(hook(payload)).catch((error) => {
        logServerWarn('Verified online match persistence failed', error);
      });
    } catch (error) {
      logServerWarn('Verified online match persistence failed', error);
    }
  }

  private broadcastState(room: InternalRoom, excludePlayerId?: string): void {
    if (room.mode === 'tower-rush' && room.towerRushEngine) {
      for (const player of room.players) {
        if (excludePlayerId && player.id === excludePlayerId) continue;
        if (player.socket && player.socket.readyState === WS_OPEN_STATE) {
          const state = this.serializeRoom(room, player.id);
          const payload: ServerRoomMessage = { type: 'room:state', state };
          try {
            player.socket.send(JSON.stringify(payload));
          } catch {
            // Ignore write errors on closing sockets
          }
        }
      }
      return;
    }

    const state = this.serializeRoom(room);
    const payload: ServerRoomMessage = { type: 'room:state', state };
    const serialized = JSON.stringify(payload);
    for (const player of room.players) {
      if (excludePlayerId && player.id === excludePlayerId) continue;
      if (player.socket && player.socket.readyState === WS_OPEN_STATE) {
        try {
          player.socket.send(serialized);
        } catch {
          // Ignore write errors on closing sockets
        }
      }
    }
  }

  private send(socket: RoomSocketLike, message: ServerRoomMessage): void {
    if (socket.readyState !== WS_OPEN_STATE) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // Ignore write errors on closing sockets
    }
  }
}
