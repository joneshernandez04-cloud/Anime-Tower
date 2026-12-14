import type {
  EconomyNonGrantReason,
  EconomyTransactionKind,
  RewardBreakdownLine,
} from '../game/economyRules';
import type {
  AchievementView,
  MissionView,
  ProgressionDelta,
  ProgressionMetrics,
  ProgressionSummary,
} from '../game/progressionCatalog';
import type { GameSummary } from '../game/types';
import {
  inspectLocalStatsForMigration,
  saveLocalMigrationMarker,
  type LocalMigrationPayload,
} from '../game/storage';

export interface AccountProfile {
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

export interface AuthSessionState {
  authenticated: boolean;
  mode: 'guest' | 'account';
  persistenceEnabled: boolean;
  googleAuthEnabled?: boolean;
  googleClientId?: string | null;
  player: AccountProfile | null;
  error?: string;
}

export interface CloudPlayerStats {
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
  verifiedAccuracyPct: number;
  verifiedBestStreak: number;
}

export interface CloudMatchHistoryItem {
  matchId: string;
  mode: 'classic' | 'infinite' | 'versus' | 'survival';
  topicId: string;
  topicName: string;
  roomCode: string | null;
  verificationSource: 'server_verified' | 'unverified_client' | 'local_import';
  score: number;
  correctAnswers: number;
  totalAnswers: number;
  floorReached: number;
  won: boolean;
  rankLabel: string;
  finishedAt: string;
}

export interface CompetitiveRankingRow {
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

export type CloudEconomyTrustLevel =
  | 'unverified_client'
  | 'server_verified'
  | 'system';

export interface CloudEconomyTransaction {
  id: string;
  playerId: string;
  idempotencyKey: string;
  kind: EconomyTransactionKind;
  trustLevel: CloudEconomyTrustLevel;
  delta: number;
  balanceAfter: number;
  sourceRef: string;
  description: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CloudEconomyState {
  playerId: string;
  currencyName: string;
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  unlockedAvatarIds: string[];
  activeAvatarId: string;
  recentTransactions: CloudEconomyTransaction[];
  updatedAt: string;
}

export interface CloudMatchRewardOutcome {
  granted: boolean;
  duplicate: boolean;
  grantedFragments: number;
  rawFragments: number;
  newBalance: number;
  breakdown: RewardBreakdownLine[];
  isNewInfiniteRecord: boolean;
  isFirstTopicClear: boolean;
  cappedByDailyLimit: boolean;
  /** Solo client matches permanently retain `unverified_client` */
  trustLevel: 'unverified_client';
  nonGrantReason?: EconomyNonGrantReason;
  transactionId: string | null;
}

export interface CloudRecordMatchResponse {
  matchId: string;
  idempotencyKey: string;
  duplicate: boolean;
  verificationSource: 'unverified_client' | 'server_verified' | 'local_import';
  reward?: CloudMatchRewardOutcome;
  progressionDelta?: ProgressionDelta;
}

export interface CloudProgressionState {
  playerId: string;
  missions: MissionView[];
  achievements: AchievementView[];
  metrics: ProgressionMetrics;
  summary: ProgressionSummary;
  updatedAt: string;
}

export interface CloudMissionClaimResponse {
  ok: true;
  duplicate: false;
  missionId: string;
  rewardFragments: number;
  balanceAfter: number;
  lifetimeEarned: number;
  transaction: CloudEconomyTransaction;
  progression: CloudProgressionState;
}

export interface CloudAvatarPurchaseResponse {
  ok: true;
  duplicate: false;
  purchasedAvatarId: string;
  pricePaid: number;
  balanceAfter: number;
  lifetimeSpent?: number;
  unlockedAvatarIds: string[];
  activeAvatarId: string;
  transaction: CloudEconomyTransaction;
}

export interface CloudSetActiveAvatarResponse {
  ok: true;
  activeAvatarId: string;
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: string;
  details?: Record<string, unknown>;
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      credentials: 'include',
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });

    const json = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          typeof json.error === 'string'
            ? json.error
            : `Error de red (HTTP ${response.status}).`,
        code: typeof json.code === 'string' ? json.code : undefined,
        details: json,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: json as T,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Sin conexión con el servidor de persistencia.',
      code: 'NETWORK_ERROR',
    };
  }
}

export async function fetchAuthSession(): Promise<AuthSessionState> {
  const res = await requestJson<AuthSessionState>('/api/auth/me', {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok || !res.data) {
    return {
      authenticated: false,
      mode: 'guest',
      persistenceEnabled: res.status === 503,
      player: null,
      error: res.error,
    };
  }
  return res.data;
}

export async function registerAccount(params: {
  username: string;
  displayName?: string;
  email?: string;
  password: string;
}): Promise<ApiResult<{ authenticated: boolean; player: AccountProfile }>> {
  return requestJson('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginAccount(params: {
  username: string;
  password: string;
}): Promise<ApiResult<{ authenticated: boolean; player: AccountProfile }>> {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function authenticateWithGoogle(
  credential: string
): Promise<
  ApiResult<{
    authenticated: boolean;
    isNewAccount?: boolean;
    player: AccountProfile;
  }>
> {
  return requestJson('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  });
}

export async function linkGoogleAccount(params: {
  credential: string;
  currentPassword?: string;
}): Promise<
  ApiResult<{
    ok: true;
    alreadyLinked: boolean;
    player: AccountProfile;
  }>
> {
  return requestJson('/api/auth/google/link', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function logoutAccount(): Promise<ApiResult<{ authenticated: false }>> {
  return requestJson('/api/auth/logout', {
    method: 'POST',
  });
}

export async function updateAccountUsername(username: string): Promise<
  ApiResult<{
    ok: true;
    changed: boolean;
    player: AccountProfile;
  }>
> {
  return requestJson('/api/profile/username', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export async function fetchCloudProfileStats(): Promise<
  ApiResult<{
    player: AccountProfile;
    stats: CloudPlayerStats;
    migrationsCount: number;
  }>
> {
  return requestJson('/api/profile/stats', {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function fetchCloudMatchHistory(params?: {
  limit?: number;
  mode?: string;
}): Promise<
  ApiResult<{
    items: CloudMatchHistoryItem[];
    total: number;
  }>
> {
  const qs = new URLSearchParams();
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.mode) qs.set('mode', params.mode);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson(`/api/profile/history${suffix}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function recordSinglePlayerMatchToCloud(
  summary: GameSummary,
  idempotencyKey: string
): Promise<ApiResult<CloudRecordMatchResponse>> {
  return requestJson<CloudRecordMatchResponse>('/api/matches/record', {
    method: 'POST',
    body: JSON.stringify({
      idempotencyKey,
      mode: summary.gameMode,
      topicId: summary.topicId,
      score: summary.totalScore,
      correctCount: summary.correctCount,
      failedCount: summary.failedCount,
      maxLevelReached: summary.maxLevelReached,
      bestStreak: summary.bestStreak,
      completedTower: summary.completedTower,
      rank: summary.rank,
      playedAt: summary.playedAt,
      durationMs: Math.max(0, Math.round((summary.totalTimeSeconds || 0) * 1000)),
    }),
  });
}

export async function migrateLocalStatsToAccount(
  playerId: string,
  payloadOverride?: LocalMigrationPayload
): Promise<
  ApiResult<{
    migrationId: string;
    fingerprint: string;
    duplicate: boolean;
    importedGames: number;
    importedRecentMatches: number;
    importedTopics: number;
  }>
> {
  let payload = payloadOverride;
  if (!payload) {
    const inspection = inspectLocalStatsForMigration(playerId);
    if (inspection.status === 'already_migrated') {
      return {
        ok: true,
        status: 200,
        data: {
          migrationId: 'local_cached',
          fingerprint: inspection.marker?.serverFingerprint ?? '',
          duplicate: true,
          importedGames: inspection.marker?.importedGames ?? 0,
          importedRecentMatches: 0,
          importedTopics: 0,
        },
      };
    }
    if (inspection.status !== 'ready' || !inspection.payload) {
      return {
        ok: false,
        status: 400,
        error: inspection.reason ?? 'No hay datos locales válidos para migrar.',
        code: inspection.status.toUpperCase(),
      };
    }
    payload = inspection.payload;
  }

  const res = await requestJson<{
    migrationId: string;
    fingerprint: string;
    duplicate: boolean;
    importedGames: number;
    importedRecentMatches: number;
    importedTopics: number;
  }>('/api/profile/migrate-local', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (res.ok && res.data) {
    saveLocalMigrationMarker({
      version: 1,
      playerId,
      fingerprintSeed: payload.fingerprintSeed,
      serverFingerprint: res.data.fingerprint,
      migratedAt: new Date().toISOString(),
      importedGames: res.data.importedGames,
    });
  }

  return res;
}

export async function fetchCompetitiveRankings(params?: {
  scope?: 'global' | 'mode' | 'topic';
  mode?: 'versus' | 'survival';
  topicId?: string;
  limit?: number;
}): Promise<
  ApiResult<{
    entries: CompetitiveRankingRow[];
    scope: string;
    verificationPolicy: string;
  }>
> {
  const qs = new URLSearchParams();
  qs.set('scope', params?.scope ?? 'global');
  if (params?.mode) qs.set('mode', params.mode);
  if (params?.topicId) qs.set('topicId', params.topicId);
  if (params?.limit) qs.set('limit', String(params.limit));
  return requestJson(`/api/rankings?${qs.toString()}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

/* -------------------- CLOUD ECONOMY & AVATARS API (ETAPA 5 · FASE 3) -------------------- */

export async function fetchCloudEconomyState(params?: {
  recentLimit?: number;
}): Promise<ApiResult<CloudEconomyState>> {
  const qs = new URLSearchParams();
  if (params?.recentLimit !== undefined) {
    qs.set('recentLimit', String(params.recentLimit));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<CloudEconomyState>(`/api/economy/state${suffix}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function fetchCloudEconomyTransactions(params?: {
  limit?: number;
  offset?: number;
}): Promise<
  ApiResult<{
    playerId: string;
    limit: number;
    offset: number;
    items: CloudEconomyTransaction[];
    total: number;
  }>
> {
  const qs = new URLSearchParams();
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  if (params?.offset !== undefined) qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson(`/api/economy/transactions${suffix}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function purchaseCloudAvatar(
  avatarId: string
): Promise<ApiResult<CloudAvatarPurchaseResponse>> {
  return requestJson<CloudAvatarPurchaseResponse>('/api/avatars/purchase', {
    method: 'POST',
    body: JSON.stringify({ avatarId }),
  });
}

export async function setCloudActiveAvatar(
  avatarId: string
): Promise<ApiResult<CloudSetActiveAvatarResponse>> {
  return requestJson<CloudSetActiveAvatarResponse>('/api/avatars/active', {
    method: 'PUT',
    body: JSON.stringify({ avatarId }),
  });
}

/* -------------------- MISSIONS & ACHIEVEMENTS PROGRESSION API (LOTE 2L) -------------------- */

export async function fetchCloudProgressionState(): Promise<
  ApiResult<CloudProgressionState>
> {
  return requestJson<CloudProgressionState>('/api/progression/state', {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function claimCloudMissionReward(
  missionId: string
): Promise<ApiResult<CloudMissionClaimResponse>> {
  return requestJson<CloudMissionClaimResponse>(
    `/api/progression/missions/${encodeURIComponent(missionId)}/claim`,
    {
      method: 'POST',
    }
  );
}
