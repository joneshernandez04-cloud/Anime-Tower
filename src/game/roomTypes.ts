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

export type OnlineRoomMode = 'versus' | 'survival' | 'tower-rush';
export type OnlineRoomPhase = 'lobby' | 'roulette' | 'preparing' | 'intro' | 'playing' | 'finished';
export type OnlineTopicSelectionMode = 'roulette' | 'manual';
export type TowerRushTowerFloors = 7 | 10;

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

export interface OnlineRoomState {
  code: string;
  mode: OnlineRoomMode;
  phase: OnlineRoomPhase;
  serverNow: number;
  hostPlayerId: string;
  topicMode: OnlineTopicSelectionMode;
  selectedTopicId: string;
  /** Shared complete tower selected for the room (host-controlled in lobby, locked on match start) */
  selectedTowerId: TowerId;
  /** Number of floors for Tower Rush (7 or 10, host-controlled in lobby) */
  towerFloors?: TowerRushTowerFloors;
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
      playerName: string;
      avatarId?: string;
      topicMode?: OnlineTopicSelectionMode;
      selectedTopicId?: string;
      selectedTowerId?: TowerId;
      towerFloors?: TowerRushTowerFloors;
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
      type: 'pong';
      serverNow: number;
    };
