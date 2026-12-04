import type {
  DifficultyLabel,
  InfiniteTrapTier,
  RoulettePoolFilter,
  SurvivalSeatSlot,
  SurvivalTowerRecord,
  TowerLevelStatus,
  VersusTeam,
} from './types.ts';

export type OnlineRoomMode = 'versus' | 'survival';
export type OnlineRoomPhase = 'lobby' | 'roulette' | 'intro' | 'playing' | 'finished';
export type OnlineTopicSelectionMode = 'roulette' | 'manual';

export interface OnlineRoomPlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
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

export interface OnlineRoomResult {
  winnerPlayerId: string;
  winnerName: string;
  winnerSlot: SurvivalSeatSlot;
  winnerTeam?: VersusTeam;
  finishReason: 'timeout' | 'forfeit' | 'disconnect';
  decisiveFloor: number;
  decisivePrompt: string;
  decisiveTopicId: string;
  decisiveTopicName: string;
  decisiveValidAnswers: string[];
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
      topicMode?: OnlineTopicSelectionMode;
      selectedTopicId?: string;
      poolFilter?: RoulettePoolFilter;
      initialLives?: number;
    }
  | {
      type: 'room:join';
      code: string;
      playerName: string;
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
      type: 'pong';
      serverNow: number;
    };
