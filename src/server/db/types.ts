export type VerificationSource =
  | 'server_verified'
  | 'unverified_client'
  | 'local_import';

export type MatchMode = 'classic' | 'infinite' | 'versus' | 'survival' | 'capitan-otaku';
export type MatchStatus = 'completed' | 'interrupted' | 'abandoned';
export type RoomSnapshotStatus =
  | 'lobby'
  | 'active'
  | 'finished'
  | 'expired'
  | 'interrupted_by_restart';

export interface DbQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbTransactionClient {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<DbQueryResult<T>>;
}

export interface DbHealthStatus {
  configured: boolean;
  status: 'disabled' | 'ok' | 'degraded';
  driver: 'pg' | 'pglite' | 'none';
  latencyMs: number | null;
}

export interface DbQueryExecutor {
  readonly driverName: 'pg' | 'pglite' | 'none';
  isConfigured(): boolean;
  query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<DbQueryResult<T>>;
  withTransaction<T>(fn: (client: DbTransactionClient) => Promise<T>): Promise<T>;
  ping(): Promise<DbHealthStatus>;
  close(): Promise<void>;
}

export class DatabaseUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'DATABASE_UNAVAILABLE';

  constructor(
    message = 'El servicio de persistencia en base de datos no está disponible en este momento.'
  ) {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export class DatabaseConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code: string;

  constructor(message: string, code = 'CONFLICT') {
    super(message);
    this.name = 'DatabaseConflictError';
    this.code = code;
  }
}

export interface PlayerPublicProfile {
  id: string;
  username: string;
  displayName: string;
  email?: string | null;
  hasPassword?: boolean;
  hasGoogleLinked?: boolean;
  needsUsernameSetup?: boolean;
  freeUsernameChangesUsed?: number;
  canChangeUsernameFree?: boolean;
  usernameChangedAt?: string | null;
  role: 'player' | 'admin';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PersistedPlayerStats {
  playerId: string;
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
  verifiedMatchesPlayed: number;
  verifiedWins: number;
  verifiedBestScore: number;
  verifiedTotalScore: number;
  verifiedCorrectAnswers: number;
  verifiedTotalAnswers: number;
  verifiedAccuracyPct: number;
  verifiedBestStreak: number;
  updatedAt: string;
}

export interface PersistedTopicStat {
  topicId: string;
  topicName: string;
  plays: number;
  completions: number;
  bestScore: number;
  totalAnswered: number;
  totalCorrect: number;
  verifiedPlays: number;
  verifiedWins: number;
  verifiedBestScore: number;
}

export interface PersistedMatchHistoryItem {
  matchId: string;
  idempotencyKey: string;
  mode: MatchMode;
  topicId: string;
  topicName: string;
  roomCode: string | null;
  verificationSource: VerificationSource;
  status: MatchStatus;
  score: number;
  correctAnswers: number;
  totalAnswers: number;
  maxStreak: number;
  floorReached: number;
  placement: number;
  won: boolean;
  completedTower: boolean;
  rankLabel: string;
  finishedAt: string;
}

export interface CompetitiveRankingEntry {
  rank: number;
  playerId: string;
  username: string;
  displayName: string;
  bestScore: number;
  wins: number;
  matchesPlayed: number;
  accuracyPct: number;
  bestStreak: number;
  verificationSource: 'server_verified';
}

export interface RoomSnapshotRecord {
  roomCode: string;
  roomId: string;
  mode: 'versus' | 'survival';
  status: RoomSnapshotStatus;
  phase: string;
  hostLabel: string;
  hostPlayerId: string | null;
  currentTopicId: string | null;
  currentTopicName: string | null;
  roundNumber: number;
  seriesMatchesPlayed: number;
  playerCount: number;
  stateSummary: Record<string, unknown>;
  interruptedReason: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}
