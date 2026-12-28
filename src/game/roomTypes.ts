import type { TowerId } from './towerIds.ts';
import type {
  DifficultyLabel,
  InfiniteTrapTier,
  RoulettePoolFilter,
  SurvivalSeatSlot,
  SurvivalTowerRecord,
  TowerLevelStatus,
  VersusTeam,
} from './types.ts';

export type OnlineRoomMode = 'versus' | 'survival' | 'tower-rush' | 'capitan-otaku';
export type RoomVisibility = 'private' | 'public';
export type OnlineRoomPhase = 'lobby' | 'roulette' | 'preparing' | 'intro' | 'playing' | 'finished';
export type OnlineTopicSelectionMode = 'roulette' | 'manual';
export type TowerRushTowerFloors = 7 | 10;
export type CapitanOtakuWinMode = 'rounds' | 'points';
export type CapitanOtakuRoundsOption = 5 | 6 | 7 | 8 | 9 | 10;
export type CapitanOtakuTargetScoreOption = 15 | 20 | 25 | 30;
export type CapitanOtakuTurnSecondsOption = 15 | 20 | 25 | 30;

export type TowerRushMatchPhase = 'intro' | 'playing' | 'podium' | 'closed';

export type TowerRushPlayerStatus =
  | 'racing'
  | 'locked_timeout'
  | 'won'
  | 'finished'
  | 'left';

export interface TowerRushPlayerPublicState {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId: string;
  isHost: boolean;
  connected: boolean;
  status: TowerRushPlayerStatus;
  currentFloor: number;
  highestFloorReached: number;
  floorsCompletedByAnswer: number;
  correctAnswers: number;
  wrongAttempts: number;
  wrongAttemptsCurrentFloor: number;
  isValidatingCurrentFloor: boolean;
  floorStartedAtMs: number | null;
  floorEndsAt: number | null;
  effectiveDeadlineAt: number | null;
  totalCorrectTimeMs: number;
  placement: number | null;
  wins: number;
  rematchVote: 'pending' | 'accepted' | 'declined';
}

export interface TowerRushQuestionRecap {
  floor: number;
  question: string;
  possibleAnswers: string[];
  mostObviousAnswer: string | null;
}

export interface TowerRushPublicState {
  matchPhase: TowerRushMatchPhase;
  totalFloors: TowerRushTowerFloors;
  introEndsAt: number | null;
  rematchEndsAt: number | null;
  myQuestion: VersusQuestionPublic | null;
  myUsedAnswers: string[];
  players: TowerRushPlayerPublicState[];
  winnerPlayerId: string | null;
  hasWinner: boolean;
  winnerElapsedMs: number | null;
  questionRecap?: TowerRushQuestionRecap[];
}

export type VersusMatchPhase =
  | 'lobby'
  | 'intro'
  | 'round_open'
  | 'round_reveal'
  | 'sudden_death'
  | 'podium'
  | 'closed';

export type VersusPlayerParticipationState =
  | 'active'
  | 'eliminated'
  | 'spectator'
  | 'finished';

export interface VersusQuestionPublic {
  questionId: string;
  level: number;
  difficulty: DifficultyLabel;
  prompt: string;
  trapTier: InfiniteTrapTier;
}

export interface VersusSealedGroup {
  canonicalId: string;
  canonicalName: string;
  playerIds: string[];
  count: number;
}

export interface VersusRoundRevealState {
  roundId: number;
  sealedGroups: VersusSealedGroup[];
  noAnswerPlayerIds: string[];
  wrongAttemptsByPlayerId: Record<string, number>;
  validReferenceAnswers: string[];
  eliminatedPlayerIds: string[];
  advancedPlayerIds: string[];
  /** Server-authoritative timestamp when round_reveal started (enables exact reconnect recovery) */
  revealStartedAt?: number;
  revealEndsAt: number;
}

export interface VersusPlayerPublicState {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId: string;
  isHost: boolean;
  connected: boolean;
  participationState: VersusPlayerParticipationState;
  currentFloor: number;
  hasAnsweredCurrentRound: boolean;
  isValidatingCurrentRound: boolean;
  wrongAttemptsCurrentRound: number;
  effectiveDeadlineAt: number | null;
  answeredAtMs: number | null;
  eliminatedAtRound: number | null;
  placement: number | null;
  score: number;
  correctAnswers: number;
  wins: number;
  rematchVote: 'pending' | 'accepted' | 'declined';
}

export interface VersusPublicState {
  matchPhase: VersusMatchPhase;
  roundId: number;
  isSuddenDeath: boolean;
  suddenDeathRound: number;
  currentFloor: number;
  introEndsAt: number | null;
  roundEndsAt: number | null;
  revealEndsAt: number | null;
  rematchEndsAt: number | null;
  currentQuestion: VersusQuestionPublic | null;
  globalUsedAnswers: OnlineRoomUsedAnswer[];
  reveal: VersusRoundRevealState | null;
  players: VersusPlayerPublicState[];
  isTie: boolean;
  winnerPlayerIds: string[];
  hasWinner: boolean;
}

export interface OnlineRoomPlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId?: string;
  isHost: boolean;
  connected: boolean;
  team?: VersusTeam;
  lives: number;
  maxLives: number;
  eliminated: boolean;
  eliminatedAtOrder: number | null;
  floorsCleared: number;
  score: number;
  fastestSeconds: number | null;
  towersSurvived: number;
  wins: number;
}

export interface OnlineRoomFloor {
  level: number;
  status: TowerLevelStatus;
  answer?: string;
  playerSlot?: SurvivalSeatSlot;
  playerName?: string;
  team?: VersusTeam;
}

export interface OnlineRoomUsedAnswer {
  level: number;
  canonicalName: string;
  playerSlot: SurvivalSeatSlot;
  playerName: string;
  team?: VersusTeam;
}

export interface OnlineRoomQuestionView {
  level: number;
  difficulty: DifficultyLabel;
  prompt: string;
  trapTier: InfiniteTrapTier;
}

export interface OnlineRoomFeedback {
  id: number;
  type: 'accepted' | 'invalid' | 'duplicate' | 'timeout' | 'forfeit' | 'life-lost' | 'info' | 'error';
  message: string;
  actorName?: string;
  actorSlot?: SurvivalSeatSlot;
  points?: number;
}

export interface OnlineRoomRouletteState {
  candidateTopicIds: string[];
  selectedTopicId: string;
  selectedTopicName: string;
  revealEndsAt: number;
  notice?: string;
}

export interface VersusLostRoundPlayerAnswer {
  playerId: string;
  playerName: string;
  slot: SurvivalSeatSlot;
  canonicalName: string | null;
  eliminatedThisRound: boolean;
}

export interface VersusLostRoundRecord {
  roundId: number;
  floor: number;
  isSuddenDeath: boolean;
  prompt: string;
  mostObviousAnswer: string | null;
  validReferenceAnswers: string[];
  eliminatedPlayerIds: string[];
  playerAnswers: VersusLostRoundPlayerAnswer[];
}

export interface OnlineRoomResult {
  winnerPlayerId: string;
  winnerPlayerIds?: string[];
  isTie?: boolean;
  winnerName: string;
  winnerSlot: SurvivalSeatSlot;
  winnerTeam?: VersusTeam;
  finishReason: 'timeout' | 'forfeit' | 'disconnect' | 'elimination' | 'tie' | 'race_win' | 'all_locked';
  decisiveFloor: number;
  decisivePrompt: string;
  decisiveTopicId: string;
  decisiveTopicName: string;
  decisiveValidAnswers: string[];
  versusLostRounds?: VersusLostRoundRecord[];
  podium: OnlineRoomPlayer[];
  totalFloorsCleared: number;
  totalTowersPlayed: number;
  towerHistory: SurvivalTowerRecord[];
}

export type CapitanOtakuMatchPhasePublic =
  | 'waiting'
  | 'round_preparing'
  | 'betting'
  | 'round_closing'
  | 'round_suspense'
  | 'round_reveal'
  | 'scoring'
  | 'next_round'
  | 'podium'
  | 'closed';

export type CapitanOtakuRoundRolePublic =
  | 'pending'
  | 'captain'
  | 'crew'
  | 'desert'
  | 'timeout'
  | 'left';

export type CapitanOtakuRoundOutcomePublic = 'survive' | 'sink' | 'void';

export interface CapitanOtakuQuestionPublicView {
  questionId: string;
  prompt: string;
  anime: string;
  source: 'wiki' | 'anilist';
  categoryLabel: string;
}

export interface CapitanOtakuPlayerPublicView {
  id: string;
  seatIndex: number;
  name: string;
  avatarId: string;
  connected: boolean;
  leftMatch: boolean;
  score: number;
  captainRounds: number;
  roundRole: CapitanOtakuRoundRolePublic;
  lastBidCanonical: string | null;
  placement: number | null;
}

export interface CapitanOtakuRoundRevealPublicView {
  roundNumber: number;
  outcome: CapitanOtakuRoundOutcomePublic;
  exactAnswerCanonical: string;
  explanation: string;
  sourceUrl: string;
  captainId: string | null;
  bidCanonical: string | null;
  pointsDeltaByPlayerId: Record<string, number>;
  rolesByPlayerId: Record<string, CapitanOtakuRoundRolePublic>;
  captainRoundAwardedToPlayerId: string | null;
}

export interface CapitanOtakuPodiumPublicEntry {
  placement: number;
  id: string;
  name: string;
  avatarId: string;
  score: number;
  captainRounds: number;
}

export interface CapitanOtakuPublicState {
  matchId: string;
  phase: CapitanOtakuMatchPhasePublic;
  roundNumber: number;
  totalRounds: number;
  winMode?: CapitanOtakuWinMode;
  targetScore?: CapitanOtakuTargetScoreOption | null;
  currentQuestion: CapitanOtakuQuestionPublicView | null;
  currentBidCanonical: string | null;
  currentCaptainId: string | null;
  turnOrderPlayerIds: string[];
  turnPlayerId: string | null;
  turnSeq: number;
  turnStartedAtMs: number | null;
  turnDurationMs: number;
  turnEndsAtMs: number | null;
  players: CapitanOtakuPlayerPublicView[];
  reveal: CapitanOtakuRoundRevealPublicView | null;
  revealGeneration: number;
  suspenseEndsAtMs?: number | null;
  revealStartedAtMs: number | null;
  revealEndsAtMs: number | null;
  revealRequiredPlayerIds: readonly string[];
  revealContinuePlayerIds: readonly string[];
  podium: CapitanOtakuPodiumPublicEntry[];
  isTie: boolean;
  winnerIds: string[];
}

export type CapitanOtakuActionPayload =
  | { kind: 'raiseBid'; bid: string | number }
  | { kind: 'joinCrew' }
  | { kind: 'desert' };

export interface PublicRoomSummaryDTO {
  readonly code: string;
  readonly mode: OnlineRoomMode;
  readonly phase: OnlineRoomPhase;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly topicMode: OnlineTopicSelectionMode;
  readonly selectedTopicId: string;
  readonly selectedTowerId: TowerId;
  readonly poolFilter: RoulettePoolFilter;
  readonly towerFloors?: TowerRushTowerFloors;
  readonly initialLives?: number;
  readonly captainWinMode?: CapitanOtakuWinMode;
  readonly captainRounds?: CapitanOtakuRoundsOption;
  readonly captainTargetScore?: CapitanOtakuTargetScoreOption;
  readonly captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
}

export interface OnlineRoomState {
  code: string;
  mode: OnlineRoomMode;
  visibility?: RoomVisibility;
  phase: OnlineRoomPhase;
  serverNow: number;
  hostPlayerId: string;
  topicMode: OnlineTopicSelectionMode;
  selectedTopicId: string;
  /** Shared complete tower selected for the room (host-controlled in lobby, locked on match start) */
  selectedTowerId: TowerId;
  /** Number of floors for Tower Rush (7 or 10, host-controlled in lobby) */
  towerFloors?: TowerRushTowerFloors;
  /** Capitán Otaku match format (host-controlled in lobby) */
  captainWinMode?: CapitanOtakuWinMode;
  captainRounds?: CapitanOtakuRoundsOption;
  captainTargetScore?: CapitanOtakuTargetScoreOption;
  captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
  poolFilter: RoulettePoolFilter;
  initialLives: number;
  roundNumber: number;
  seriesMatchesPlayed: number;
  players: OnlineRoomPlayer[];
  activePlayerId: string | null;
  activeFloorNumber: number;
  currentTopicId: string | null;
  currentTopicName: string | null;
  currentQuestion: OnlineRoomQuestionView | null;
  turnEndsAt: number | null;
  pausedRemainingMs: number | null;
  introEndsAt: number | null;
  introSource: 'manual' | 'roulette' | null;
  isValidating: boolean;
  ascendingLevel: number | null;
  floors: OnlineRoomFloor[];
  usedAnswers: OnlineRoomUsedAnswer[];
  feedback: OnlineRoomFeedback | null;
  roulette: OnlineRoomRouletteState | null;
  result: OnlineRoomResult | null;
  versus?: VersusPublicState | null;
  towerRush?: TowerRushPublicState | null;
  captainOtaku?: CapitanOtakuPublicState | null;
}

export interface OnlineRoomChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  avatarId: string;
  text: string;
  createdAt: number;
}

export interface OnlineRoomPreview {
  exists: boolean;
  code: string;
  mode?: OnlineRoomMode;
  phase?: OnlineRoomPhase;
  playerCount?: number;
  maxPlayers?: number;
  hostName?: string;
  canJoin?: boolean;
  interrupted?: boolean;
  status?: 'lobby' | 'active' | 'finished' | 'expired' | 'interrupted_by_restart';
  notice?: string;
}

export type ClientRoomMessage =
  | {
      type: 'room:create';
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
    }
  | {
      type: 'room:join';
      code: string;
      playerName: string;
      avatarId?: string;
    }
  | {
      type: 'room:select-avatar';
      code: string;
      playerId: string;
      playerToken: string;
      avatarId: string;
    }
  | {
      type: 'room:rejoin';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'room:update-settings';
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
    }
  | {
      type: 'room:kick';
      code: string;
      playerId: string;
      playerToken: string;
      targetPlayerId: string;
    }
  | {
      type: 'room:start';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'room:submit-answer';
      code: string;
      playerId: string;
      playerToken: string;
      answer: string;
    }
  | {
      type: 'room:forfeit';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'room:rematch';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'room:return-lobby';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'room:leave';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'versus:submit-answer';
      code: string;
      playerId: string;
      playerToken: string;
      roundId: number;
      answer: string;
    }
  | {
      type: 'versus:spectate-leave';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'versus:rematch-vote';
      code: string;
      playerId: string;
      playerToken: string;
      accept: boolean;
    }
  | {
      type: 'rush:submit-answer';
      code: string;
      playerId: string;
      playerToken: string;
      floor: number;
      answer: string;
    }
  | {
      type: 'rush:rematch-vote';
      code: string;
      playerId: string;
      playerToken: string;
      accept: boolean;
    }
  | {
      type: 'captain:action';
      code: string;
      playerId: string;
      playerToken: string;
      actionId: string;
      turnSeq: number;
      action: CapitanOtakuActionPayload;
    }
  | {
      type: 'captain:sync';
      code: string;
      playerId: string;
      playerToken: string;
    }
  | {
      type: 'captain:continue';
      code: string;
      playerId: string;
      playerToken: string;
      roundNumber: number;
    }
  | {
      type: 'tournament:create';
      topicId: string;
      towerId?: string;
      maxPlayers: 4 | 8 | 16 | 32;
    }
  | {
      type: 'tournament:join';
      code: string;
    }
  | {
      type: 'tournament:leave';
      tournamentId: string;
    }
  | {
      type: 'tournament:start';
      tournamentId: string;
    }
  | {
      type: 'tournament:spectate';
      code: string;
    }
  | {
      type: 'tournament:sync';
      tournamentId: string;
    }
  | {
      type: 'directory:subscribe';
      mode: OnlineRoomMode;
    }
  | {
      type: 'directory:unsubscribe';
      mode?: OnlineRoomMode;
    }
  | {
      type: 'quickmatch:join';
      mode: OnlineRoomMode;
      playerName: string;
      avatarId?: string;
    }
  | {
      type: 'quickmatch:cancel';
    }
  | {
      type: 'room:chat';
      code: string;
      playerId: string;
      playerToken: string;
      text: string;
    }
  | {
      type: 'ping';
    };

export type ServerRoomMessage =
  | {
      type: 'room:joined';
      code: string;
      playerId: string;
      playerToken: string;
      state: OnlineRoomState;
    }
  | {
      type: 'room:state';
      state: OnlineRoomState;
    }
  | {
      type: 'room:error';
      code?: string;
      message: string;
    }
  | {
      type: 'room:kicked';
      reason: string;
    }
  | {
      type: 'versus:answer-feedback';
      roundId: number;
      status: 'accepted' | 'invalid' | 'duplicate' | 'error';
      message: string;
      canonicalAnswer?: string;
      points?: number;
    }
  | {
      type: 'rush:answer-feedback';
      floor: number;
      status: 'accepted' | 'invalid' | 'duplicate_self' | 'error';
      message: string;
      canonicalAnswer?: string;
    }
  | {
      type: 'captain:action-accepted';
      actionId: string;
      turnSeq: number;
      deduplicated: boolean;
      currentCaptainId: string | null;
      currentBidCanonical: string | null;
      roundClosed: boolean;
    }
  | {
      type: 'captain:action-rejected';
      actionId: string;
      code: string;
      message: string;
      currentTurnSeq: number;
      deduplicated: boolean;
    }
  | {
      type: 'tournament:state';
      state: unknown;
    }
  | {
      type: 'tournament:match-assigned';
      tournamentId: string;
      matchId: string;
      roundNumber: number;
      roomCode: string;
    }
  | {
      type: 'tournament:round-advanced';
      tournamentId: string;
      roundNumber: number;
    }
  | {
      type: 'tournament:error';
      code?: string;
      message: string;
    }
  | {
      type: 'directory:snapshot';
      mode: OnlineRoomMode;
      rooms: readonly PublicRoomSummaryDTO[];
      serverNow: number;
    }
  | {
      type: 'directory:updated';
      mode: OnlineRoomMode;
      rooms: readonly PublicRoomSummaryDTO[];
      serverNow: number;
    }
  | {
      type: 'quickmatch:status';
      status: 'searching' | 'cancelled' | 'matched';
      mode: OnlineRoomMode;
      code?: string;
    }
  | {
      type: 'room:chat-message';
      message: OnlineRoomChatMessage;
    }
  | {
      type: 'room:chat-history';
      messages: OnlineRoomChatMessage[];
    }
  | {
      type: 'pong';
      serverNow: number;
    };
