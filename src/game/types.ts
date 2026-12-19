export type TopicMode = 'category' | 'franchise';

export type GameMode = 'classic' | 'infinite' | 'versus' | 'survival';

export type VersusTeam = 'red' | 'blue';
export type VersusTopicSource = 'manual' | 'roulette';
export type VersusStartPreference = 'red' | 'blue' | 'random';
export type RoulettePoolFilter = 'all' | 'franchise' | 'category';
export type SurvivalSeatSlot = 0 | 1 | 2 | 3;
export type SurvivalOrderMode = 'ordered' | 'random';

export type InfiniteTrapTier = 'bait' | 'tactical' | 'cornering' | 'extreme';

export type CategoryGroup = 'genre' | 'knowledge';

export interface TopicDefinition {
  id: string;
  name: string;
  mode: TopicMode;
  group?: CategoryGroup;
  subtitle: string;
  jpKicker: string;
  keywords: string[];
}

export type DifficultyLabel =
  | 'Fácil'
  | 'Fácil-intermedio'
  | 'Intermedio'
  | 'Intermedio-difícil'
  | 'Difícil'
  | 'Muy difícil'
  | 'Trampa extrema';

export type QuestionDifficultyTag = 'facil' | 'medio' | 'dificil' | 'extremo';

export type TowerLevelStatus = 'locked' | 'active' | 'completed' | 'failed';

export interface KnownAnswer {
  canonicalId: string;
  canonicalName: string;
  aliases: string[];
}

export interface TowerQuestion {
  id: string;
  level: number; // 1..7 in classic, 1..∞ in infinite
  topicId: string;
  topicName: string;
  difficulty: DifficultyLabel;
  difficultyTag?: QuestionDifficultyTag;
  thematicTags?: string[];
  prompt: string;
  mostObviousAnswer: string;
  mostObviousCanonicalId: string;
  trapSourceLevel?: number;
  trapTier?: InfiniteTrapTier;
  obviousAnswers: string[];
  knownAnswers: KnownAnswer[];
  closedCanonicalPool?: boolean;
  referenceNotes: string;
}

export interface UsedAnswerRecord {
  level: number;
  canonicalId: string;
  canonicalName: string;
  rawInput: string;
  aliases: string[];
  questionPrompt?: string;
}

export interface ValidationResult {
  isValid: boolean;
  canonicalAnswer: string;
  canonicalId: string;
  confidence: number;
  reason: string;
  alreadyUsed: boolean;
  source: 'local' | 'gemini';
  connectionError?: boolean;
  doubleChecked?: boolean;
}

export interface LevelOutcome {
  level: number;
  prompt: string;
  difficulty: DifficultyLabel;
  status: 'completed' | 'failed' | 'unreached';
  acceptedAnswer?: string;
  mostObviousAnswer?: string;
  mostObviousUsedAtLevel?: number;
  alternativeAnswers?: string[];
  trapRegretMessage?: string;
  escapedTrap?: boolean;
  timeUsedSeconds: number;
  timeRemainingSeconds: number;
  basePoints: number;
  speedBonus: number;
  totalPoints: number;
  attempts: number;
}

export type PlayerRank =
  | 'Aprendiz'
  | 'Explorador'
  | 'Especialista'
  | 'Maestro del Anime'
  | 'Leyenda Otaku';

export interface TrapRegretSummary {
  level: number;
  mostObviousAnswer: string;
  usedAtLevel: number;
  message: string;
}

export interface GameSummary {
  gameMode: GameMode;
  topicId: string;
  topicName: string;
  topicMode: TopicMode;
  totalScore: number;
  correctCount: number;
  failedCount: number;
  unreachedCount: number;
  successRate: number; // 0 to 100
  totalTimeSeconds: number;
  bestStreak: number;
  maxLevelReached: number;
  completedTower: boolean;
  isNewInfiniteRecord?: boolean;
  rank: PlayerRank;
  primaryTrapRegret?: TrapRegretSummary;
  outcomes: LevelOutcome[];
  playedAt: string;
}

export interface TopicPlayCount {
  topicId: string;
  topicName: string;
  plays: number;
  completions: number;
  bestScore: number;
}

export interface PlayerStats {
  gamesPlayed: number;
  gamesCompleted: number;
  bestScore: number;
  totalScoreAccumulated: number;
  averageScore: number;
  totalQuestionsAnswered: number;
  totalQuestionsCorrect: number;
  successRate: number;
  bestStreak: number;
  maxLevelRecord: number;
  infiniteGamesPlayed: number;
  infiniteBestFloor: number;
  infiniteBestScore: number;
  infiniteTotalFloorsCleared: number;
  topicStats: Record<string, TopicPlayCount>;
  recentMatches: Array<{
    gameMode?: GameMode;
    topicName: string;
    score: number;
    correctCount: number;
    maxLevelReached?: number;
    rank: PlayerRank;
    completedTower: boolean;
    playedAt: string;
  }>;
}

export type TimeoutMode = 'end-run' | 'continue';

export interface GameSettings {
  soundEnabled: boolean;
  musicEnabled: boolean;
  musicVolume: number; // 0.0 to 1.0, default 0.25
  masterMuted: boolean;
  timeoutMode: TimeoutMode;
  confidenceThreshold: number; // default 0.72
  useAiGeneration: boolean;
}

export interface VersusSessionState {
  redName: string;
  blueName: string;
  redAvatarId?: string;
  blueAvatarId?: string;
  redWins: number;
  blueWins: number;
  matchesPlayed: number;
  startingPreference: VersusStartPreference;
  lastStarter?: VersusTeam;
}

export interface VersusUsedAnswerRecord extends UsedAnswerRecord {
  team: VersusTeam;
}

export interface VersusFloorOutcome extends LevelOutcome {
  team: VersusTeam;
}

export interface VersusMatchSummary {
  topicId: string;
  topicName: string;
  topicMode: TopicMode;
  topicSource: VersusTopicSource;
  redName: string;
  blueName: string;
  redAvatarId?: string;
  blueAvatarId?: string;
  winnerTeam: VersusTeam;
  loserTeam: VersusTeam;
  finishReason: 'timeout' | 'forfeit';
  decisiveFloor: number;
  decisivePrompt: string;
  decisiveValidAnswers: string[];
  redScore: number;
  blueScore: number;
  redFloorsCleared: number;
  blueFloorsCleared: number;
  redFastestSeconds: number | null;
  blueFastestSeconds: number | null;
  outcomes: VersusFloorOutcome[];
  playedAt: string;
}

export interface SurvivalConfig {
  playerCount: 2 | 3 | 4;
  playerNames: [string, string, string, string];
  playerAvatars?: [string, string, string, string];
  initialLives: number; // 1..5, default 3
  poolFilter: RoulettePoolFilter; // default 'all'
  orderMode: SurvivalOrderMode; // default 'ordered'
}

export interface SurvivalPlayerState {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  avatarId?: string;
  lives: number;
  maxLives: number;
  eliminated: boolean;
  eliminatedAtOrder: number | null; // 1 = first eliminated, higher = survived longer
  floorsCleared: number;
  score: number;
  fastestSeconds: number | null;
  towersSurvived: number;
}

export interface SurvivalUsedAnswerRecord extends UsedAnswerRecord {
  playerSlot: SurvivalSeatSlot;
  playerName: string;
}

export interface SurvivalTowerRecord {
  roundNumber: number;
  topicId: string;
  topicName: string;
  floorsCleared: number;
  fallenPlayerSlot: SurvivalSeatSlot;
  fallenPlayerName: string;
  fallenPlayerEliminated: boolean;
  fallenPlayerRemainingLives: number;
  finishReason: 'timeout' | 'forfeit';
  decisiveFloor: number;
  decisivePrompt: string;
  decisiveValidAnswers: string[];
}

export interface SurvivalMatchSummary {
  config: SurvivalConfig;
  winner: SurvivalPlayerState;
  podium: SurvivalPlayerState[];
  totalFloorsCleared: number;
  totalTowersPlayed: number;
  towerHistory: SurvivalTowerRecord[];
  playedAt: string;
}

export type AppScreen =
  | 'title'
  | 'avatars'
  | 'progression'
  | 'select-mode'
  | 'select-topic'
  | 'solo-roulette'
  | 'playing'
  | 'results'
  | 'versus-setup'
  | 'versus-roulette'
  | 'versus-playing'
  | 'versus-results'
  | 'survival-setup'
  | 'survival-playing'
  | 'survival-results'
  | 'online-room'
  | 'daily-challenge';
