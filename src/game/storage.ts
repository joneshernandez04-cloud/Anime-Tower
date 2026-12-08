import {
  clampMusicVolume,
  DEFAULT_AUDIO_SETTINGS,
  loadAudioSettings,
  saveAudioSettings,
} from '../audio/audio-settings';
import type {
  GameSettings,
  GameSummary,
  PlayerStats,
  SurvivalConfig,
  VersusSessionState,
  VersusStartPreference,
  VersusTeam,
} from './types';

const STATS_KEY = 'anime_tower_stats_v1';
const SETTINGS_KEY = 'anime_tower_settings_v1';
const HISTORY_KEY = 'anime_tower_question_history_v1';
const VERSUS_KEY = 'anime_tower_versus_v1';
const SURVIVAL_KEY = 'anime_tower_survival_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  soundEnabled: true,
  musicEnabled: DEFAULT_AUDIO_SETTINGS.musicEnabled,
  musicVolume: DEFAULT_AUDIO_SETTINGS.musicVolume,
  masterMuted: DEFAULT_AUDIO_SETTINGS.masterMuted,
  timeoutMode: 'end-run',
  confidenceThreshold: 0.72,
  useAiGeneration: true,
};

export function createEmptyStats(): PlayerStats {
  return {
    gamesPlayed: 0,
    gamesCompleted: 0,
    bestScore: 0,
    totalScoreAccumulated: 0,
    averageScore: 0,
    totalQuestionsAnswered: 0,
    totalQuestionsCorrect: 0,
    successRate: 0,
    bestStreak: 0,
    maxLevelRecord: 0,
    infiniteGamesPlayed: 0,
    infiniteBestFloor: 0,
    infiniteBestScore: 0,
    infiniteTotalFloorsCleared: 0,
    topicStats: {},
    recentMatches: [],
  };
}

export function applySummaryToStats(
  current: PlayerStats,
  summary: GameSummary
): PlayerStats {
  const isInfinite = summary.gameMode === 'infinite';
  const gamesPlayed = current.gamesPlayed + 1;
  const gamesCompleted =
    current.gamesCompleted + (!isInfinite && summary.completedTower ? 1 : 0);
  const totalScoreAccumulated =
    current.totalScoreAccumulated + summary.totalScore;
  const averageScore = Math.round(totalScoreAccumulated / gamesPlayed);
  const bestScore = Math.max(current.bestScore, summary.totalScore);
  const matchQuestionCount = isInfinite
    ? Math.max(1, summary.correctCount + summary.failedCount)
    : 7;
  const totalQuestionsAnswered =
    current.totalQuestionsAnswered + matchQuestionCount;
  const totalQuestionsCorrect =
    current.totalQuestionsCorrect + summary.correctCount;
  const successRate =
    totalQuestionsAnswered > 0
      ? Math.round((totalQuestionsCorrect / totalQuestionsAnswered) * 100)
      : 0;
  const bestStreak = Math.max(current.bestStreak, summary.bestStreak);
  const maxLevelRecord = isInfinite
    ? current.maxLevelRecord
    : Math.max(current.maxLevelRecord, summary.maxLevelReached);

  const infiniteGamesPlayed =
    current.infiniteGamesPlayed + (isInfinite ? 1 : 0);
  const infiniteBestFloor = isInfinite
    ? Math.max(current.infiniteBestFloor, summary.maxLevelReached)
    : current.infiniteBestFloor;
  const infiniteBestScore = isInfinite
    ? Math.max(current.infiniteBestScore, summary.totalScore)
    : current.infiniteBestScore;
  const infiniteTotalFloorsCleared =
    current.infiniteTotalFloorsCleared + (isInfinite ? summary.correctCount : 0);

  const prevTopic = current.topicStats[summary.topicId] ?? {
    topicId: summary.topicId,
    topicName: summary.topicName,
    plays: 0,
    completions: 0,
    bestScore: 0,
  };

  const nextTopicStats = {
    ...current.topicStats,
    [summary.topicId]: {
      ...prevTopic,
      topicName: summary.topicName,
      plays: prevTopic.plays + 1,
      completions:
        prevTopic.completions + (!isInfinite && summary.completedTower ? 1 : 0),
      bestScore: Math.max(prevTopic.bestScore, summary.totalScore),
    },
  };

  const recentMatches = [
    {
      gameMode: summary.gameMode,
      topicName: summary.topicName,
      score: summary.totalScore,
      correctCount: summary.correctCount,
      maxLevelReached: summary.maxLevelReached,
      rank: summary.rank,
      completedTower: summary.completedTower,
      playedAt: summary.playedAt,
    },
    ...current.recentMatches,
  ].slice(0, 10);

  return {
    gamesPlayed,
    gamesCompleted,
    bestScore,
    totalScoreAccumulated,
    averageScore,
    totalQuestionsAnswered,
    totalQuestionsCorrect,
    successRate,
    bestStreak,
    maxLevelRecord,
    infiniteGamesPlayed,
    infiniteBestFloor,
    infiniteBestScore,
    infiniteTotalFloorsCleared,
    topicStats: nextTopicStats,
    recentMatches,
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
}

export function loadPlayerStats(): PlayerStats {
  const storage = getSafeStorage();
  if (!storage) return createEmptyStats();
  try {
    const raw = storage.getItem(STATS_KEY);
    if (!raw) return createEmptyStats();
    const parsedRaw: unknown = JSON.parse(raw);
    if (!isPlainObject(parsedRaw)) return createEmptyStats();
    const parsed = parsedRaw as Partial<PlayerStats>;
    const defaults = createEmptyStats();
    const topicStats = isPlainObject(parsed.topicStats)
      ? (parsed.topicStats as PlayerStats['topicStats'])
      : {};
    const recentMatches = Array.isArray(parsed.recentMatches)
      ? parsed.recentMatches.filter((item) => isPlainObject(item)) as PlayerStats['recentMatches']
      : [];

    return {
      ...defaults,
      gamesPlayed: safeNonNegativeInt(parsed.gamesPlayed, defaults.gamesPlayed),
      gamesCompleted: safeNonNegativeInt(parsed.gamesCompleted, defaults.gamesCompleted),
      bestScore: safeNonNegativeInt(parsed.bestScore, defaults.bestScore),
      totalScoreAccumulated: safeNonNegativeInt(
        parsed.totalScoreAccumulated,
        defaults.totalScoreAccumulated
      ),
      averageScore: safeNonNegativeInt(parsed.averageScore, defaults.averageScore),
      totalQuestionsAnswered: safeNonNegativeInt(
        parsed.totalQuestionsAnswered,
        defaults.totalQuestionsAnswered
      ),
      totalQuestionsCorrect: safeNonNegativeInt(
        parsed.totalQuestionsCorrect,
        defaults.totalQuestionsCorrect
      ),
      successRate: Math.min(
        100,
        safeNonNegativeInt(parsed.successRate, defaults.successRate)
      ),
      bestStreak: safeNonNegativeInt(parsed.bestStreak, defaults.bestStreak),
      maxLevelRecord: safeNonNegativeInt(parsed.maxLevelRecord, defaults.maxLevelRecord),
      infiniteGamesPlayed: safeNonNegativeInt(
        parsed.infiniteGamesPlayed,
        defaults.infiniteGamesPlayed
      ),
      infiniteBestFloor: safeNonNegativeInt(
        parsed.infiniteBestFloor,
        defaults.infiniteBestFloor
      ),
      infiniteBestScore: safeNonNegativeInt(
        parsed.infiniteBestScore,
        defaults.infiniteBestScore
      ),
      infiniteTotalFloorsCleared: safeNonNegativeInt(
        parsed.infiniteTotalFloorsCleared,
        defaults.infiniteTotalFloorsCleared
      ),
      topicStats,
      recentMatches,
    };
  } catch {
    return createEmptyStats();
  }
}

export function saveGameSummary(summary: GameSummary): PlayerStats {
  const current = loadPlayerStats();
  const next = applySummaryToStats(current, summary);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STATS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors gracefully
    }
  }
  return next;
}

export function clearPlayerStats(): PlayerStats {
  const empty = createEmptyStats();
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.removeItem(STATS_KEY);
      storage.removeItem(HISTORY_KEY);
    } catch {
      // Ignore
    }
  }
  return empty;
}

export function loadSettings(): GameSettings {
  const storage = getSafeStorage();
  if (!storage) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) {
      const audio = loadAudioSettings();
      return {
        ...DEFAULT_SETTINGS,
        soundEnabled: audio.soundEnabled,
        musicEnabled: audio.musicEnabled,
        musicVolume: audio.musicVolume,
        masterMuted: audio.masterMuted,
      };
    }
    const parsedRaw: unknown = JSON.parse(raw);
    if (!isPlainObject(parsedRaw)) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = parsedRaw as Partial<GameSettings>;
    return {
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      musicEnabled:
        typeof parsed.musicEnabled === 'boolean'
          ? parsed.musicEnabled
          : DEFAULT_SETTINGS.musicEnabled,
      musicVolume:
        parsed.musicVolume !== undefined
          ? clampMusicVolume(parsed.musicVolume)
          : DEFAULT_SETTINGS.musicVolume,
      masterMuted:
        typeof parsed.masterMuted === 'boolean'
          ? parsed.masterMuted
          : DEFAULT_SETTINGS.masterMuted,
      timeoutMode:
        parsed.timeoutMode === 'continue' ? 'continue' : 'end-run',
      confidenceThreshold:
        typeof parsed.confidenceThreshold === 'number' &&
        Number.isFinite(parsed.confidenceThreshold)
          ? Math.max(0.6, Math.min(0.9, parsed.confidenceThreshold))
          : DEFAULT_SETTINGS.confidenceThreshold,
      useAiGeneration:
        typeof parsed.useAiGeneration === 'boolean'
          ? parsed.useAiGeneration
          : DEFAULT_SETTINGS.useAiGeneration,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  const sanitized: GameSettings = {
    ...settings,
    musicVolume: clampMusicVolume(settings.musicVolume),
  };
  saveAudioSettings({
    soundEnabled: sanitized.soundEnabled,
    musicEnabled: sanitized.musicEnabled,
    musicVolume: sanitized.musicVolume,
    masterMuted: sanitized.masterMuted,
  });
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore
  }
}

export function loadRecentQuestionIds(topicId: string): string[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return [];
    const entry = parsed[topicId];
    return Array.isArray(entry)
      ? entry.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function recordRecentQuestions(
  topicId: string,
  questionPromptsOrIds: string[]
): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const map: Record<string, string[]> = isPlainObject(parsed)
      ? (parsed as Record<string, string[]>)
      : {};
    const existing = Array.isArray(map[topicId])
      ? map[topicId].filter((item): item is string => typeof item === 'string')
      : [];
    const merged = [...questionPromptsOrIds, ...existing].slice(0, 28);
    map[topicId] = merged;
    storage.setItem(HISTORY_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export const DEFAULT_VERSUS_SESSION: VersusSessionState = {
  redName: 'Equipo Rojo',
  blueName: 'Equipo Azul',
  redWins: 0,
  blueWins: 0,
  matchesPlayed: 0,
  startingPreference: 'red',
};

export function sanitizeTeamName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 18);
  return cleaned || fallback;
}

export function resolveStartingTeam(
  preference: VersusStartPreference,
  previousStarter?: VersusTeam,
  alternateOnRematch = false
): VersusTeam {
  if (alternateOnRematch && previousStarter) {
    return previousStarter === 'red' ? 'blue' : 'red';
  }
  if (preference === 'red' || preference === 'blue') {
    return preference;
  }
  return Math.random() < 0.5 ? 'red' : 'blue';
}

export function loadVersusSession(): VersusSessionState {
  const storage = getSafeStorage();
  if (!storage) return { ...DEFAULT_VERSUS_SESSION };
  try {
    const raw = storage.getItem(VERSUS_KEY);
    if (!raw) return { ...DEFAULT_VERSUS_SESSION };
    const parsedRaw: unknown = JSON.parse(raw);
    if (!isPlainObject(parsedRaw)) return { ...DEFAULT_VERSUS_SESSION };
    const parsed = parsedRaw as Partial<VersusSessionState>;
    const pref =
      parsed.startingPreference === 'red' ||
      parsed.startingPreference === 'blue' ||
      parsed.startingPreference === 'random'
        ? parsed.startingPreference
        : DEFAULT_VERSUS_SESSION.startingPreference;
    return {
      redName: sanitizeTeamName(parsed.redName ?? '', 'Equipo Rojo'),
      blueName: sanitizeTeamName(parsed.blueName ?? '', 'Equipo Azul'),
      ...(typeof parsed.redAvatarId === 'string' && parsed.redAvatarId
        ? { redAvatarId: parsed.redAvatarId }
        : {}),
      ...(typeof parsed.blueAvatarId === 'string' && parsed.blueAvatarId
        ? { blueAvatarId: parsed.blueAvatarId }
        : {}),
      redWins:
        typeof parsed.redWins === 'number' && parsed.redWins >= 0
          ? Math.floor(parsed.redWins)
          : 0,
      blueWins:
        typeof parsed.blueWins === 'number' && parsed.blueWins >= 0
          ? Math.floor(parsed.blueWins)
          : 0,
      matchesPlayed:
        typeof parsed.matchesPlayed === 'number' && parsed.matchesPlayed >= 0
          ? Math.floor(parsed.matchesPlayed)
          : 0,
      startingPreference: pref,
      lastStarter:
        parsed.lastStarter === 'red' || parsed.lastStarter === 'blue'
          ? parsed.lastStarter
          : undefined,
    };
  } catch {
    return { ...DEFAULT_VERSUS_SESSION };
  }
}

export function saveVersusSession(session: VersusSessionState): VersusSessionState {
  const sanitized: VersusSessionState = {
    ...session,
    redName: sanitizeTeamName(session.redName, 'Equipo Rojo'),
    blueName: sanitizeTeamName(session.blueName, 'Equipo Azul'),
    redWins: Math.max(0, Math.floor(session.redWins)),
    blueWins: Math.max(0, Math.floor(session.blueWins)),
    matchesPlayed: Math.max(0, Math.floor(session.matchesPlayed)),
  };
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(VERSUS_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota errors gracefully
    }
  }
  return sanitized;
}

export function applyVersusWin(
  current: VersusSessionState,
  winner: VersusTeam,
  starter: VersusTeam
): VersusSessionState {
  return {
    ...current,
    redWins: current.redWins + (winner === 'red' ? 1 : 0),
    blueWins: current.blueWins + (winner === 'blue' ? 1 : 0),
    matchesPlayed: current.matchesPlayed + 1,
    lastStarter: starter,
  };
}

export function recordVersusWin(
  winner: VersusTeam,
  starter: VersusTeam
): VersusSessionState {
  const current = loadVersusSession();
  const next = applyVersusWin(current, winner, starter);
  return saveVersusSession(next);
}

export function resetVersusScoreboard(
  current: VersusSessionState
): VersusSessionState {
  return saveVersusSession({
    ...current,
    redWins: 0,
    blueWins: 0,
    matchesPlayed: 0,
    lastStarter: undefined,
  });
}

export const DEFAULT_SURVIVAL_CONFIG: SurvivalConfig = {
  playerCount: 3,
  playerNames: ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4'],
  initialLives: 3,
  poolFilter: 'all',
  orderMode: 'ordered',
};

export function loadSurvivalConfig(): SurvivalConfig {
  const storage = getSafeStorage();
  if (!storage) return { ...DEFAULT_SURVIVAL_CONFIG };
  try {
    const raw = storage.getItem(SURVIVAL_KEY);
    if (!raw) return { ...DEFAULT_SURVIVAL_CONFIG };
    const parsedRaw: unknown = JSON.parse(raw);
    if (!isPlainObject(parsedRaw)) return { ...DEFAULT_SURVIVAL_CONFIG };
    const parsed = parsedRaw as Partial<SurvivalConfig>;
    const count =
      parsed.playerCount === 2 ||
      parsed.playerCount === 3 ||
      parsed.playerCount === 4
        ? parsed.playerCount
        : DEFAULT_SURVIVAL_CONFIG.playerCount;
    const rawNames = Array.isArray(parsed.playerNames)
      ? parsed.playerNames
      : DEFAULT_SURVIVAL_CONFIG.playerNames;
    const playerNames: [string, string, string, string] = [
      sanitizeTeamName(String(rawNames[0] ?? ''), 'Jugador 1'),
      sanitizeTeamName(String(rawNames[1] ?? ''), 'Jugador 2'),
      sanitizeTeamName(String(rawNames[2] ?? ''), 'Jugador 3'),
      sanitizeTeamName(String(rawNames[3] ?? ''), 'Jugador 4'),
    ];
    const initialLives =
      typeof parsed.initialLives === 'number' &&
      parsed.initialLives >= 1 &&
      parsed.initialLives <= 5
        ? Math.floor(parsed.initialLives)
        : DEFAULT_SURVIVAL_CONFIG.initialLives;
    const poolFilter =
      parsed.poolFilter === 'all' ||
      parsed.poolFilter === 'franchise' ||
      parsed.poolFilter === 'category'
        ? parsed.poolFilter
        : 'all';
    const orderMode =
      parsed.orderMode === 'ordered' || parsed.orderMode === 'random'
        ? parsed.orderMode
        : 'ordered';
    const rawAvatars = Array.isArray(parsed.playerAvatars)
      ? parsed.playerAvatars
      : null;
    const playerAvatars: [string, string, string, string] | undefined =
      rawAvatars
        ? [
            typeof rawAvatars[0] === 'string' ? rawAvatars[0] : '',
            typeof rawAvatars[1] === 'string' ? rawAvatars[1] : '',
            typeof rawAvatars[2] === 'string' ? rawAvatars[2] : '',
            typeof rawAvatars[3] === 'string' ? rawAvatars[3] : '',
          ]
        : undefined;

    return {
      playerCount: count,
      playerNames,
      ...(playerAvatars ? { playerAvatars } : {}),
      initialLives,
      poolFilter,
      orderMode,
    };
  } catch {
    return { ...DEFAULT_SURVIVAL_CONFIG };
  }
}

export function saveSurvivalConfig(config: SurvivalConfig): SurvivalConfig {
  const sanitized: SurvivalConfig = {
    playerCount:
      config.playerCount === 2 ||
      config.playerCount === 3 ||
      config.playerCount === 4
        ? config.playerCount
        : 3,
    playerNames: [
      sanitizeTeamName(config.playerNames[0] ?? '', 'Jugador 1'),
      sanitizeTeamName(config.playerNames[1] ?? '', 'Jugador 2'),
      sanitizeTeamName(config.playerNames[2] ?? '', 'Jugador 3'),
      sanitizeTeamName(config.playerNames[3] ?? '', 'Jugador 4'),
    ],
    ...(config.playerAvatars
      ? {
          playerAvatars: [
            config.playerAvatars[0] ?? '',
            config.playerAvatars[1] ?? '',
            config.playerAvatars[2] ?? '',
            config.playerAvatars[3] ?? '',
          ] as [string, string, string, string],
        }
      : {}),
    initialLives: Math.max(1, Math.min(5, Math.floor(config.initialLives))),
    poolFilter:
      config.poolFilter === 'all' ||
      config.poolFilter === 'franchise' ||
      config.poolFilter === 'category'
        ? config.poolFilter
        : 'all',
    orderMode:
      config.orderMode === 'ordered' || config.orderMode === 'random'
        ? config.orderMode
        : 'ordered',
  };
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(SURVIVAL_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota errors gracefully
    }
  }
  return sanitized;
}

/* ============================================================================
   SAFE LOCALSTORAGE MIGRATION INSPECTION & IDEMPOTENT MARKER (ETAPA 3)
   Never deletes audio/UI settings, question history, or local pass-and-play
   configurations. Rejects corrupt payloads cleanly without throwing.
   ============================================================================ */

const MIGRATION_MARKER_KEY = 'anime_tower_migration_v1';

export interface LocalMigrationMarker {
  version: 1;
  playerId: string;
  fingerprintSeed: string;
  serverFingerprint: string;
  migratedAt: string;
  importedGames: number;
}

export interface LocalMigrationPayload {
  sourceVersion: 'v1' | 'legacy_v0';
  fingerprintSeed: string;
  stats: {
    gamesPlayed: number;
    gamesCompleted: number;
    bestScore: number;
    totalScoreAccumulated: number;
    totalQuestionsAnswered: number;
    totalQuestionsCorrect: number;
    bestStreak: number;
    maxLevelRecord: number;
    infiniteGamesPlayed: number;
    infiniteBestFloor: number;
    infiniteBestScore: number;
    infiniteTotalFloorsCleared: number;
    topicStats: Record<
      string,
      {
        topicId: string;
        topicName: string;
        plays: number;
        completions: number;
        bestScore: number;
      }
    >;
    recentMatches: Array<{
      gameMode: 'classic' | 'infinite';
      topicId?: string;
      topicName: string;
      score: number;
      correctCount: number;
      maxLevelReached: number;
      rank: string;
      completedTower: boolean;
      playedAt: string;
    }>;
  };
}

export interface LocalMigrationInspection {
  status: 'empty' | 'ready' | 'already_migrated' | 'corrupt';
  hasMigratableData: boolean;
  reason?: string;
  marker?: LocalMigrationMarker | null;
  payload?: LocalMigrationPayload;
}

function computeStableSeed(input: string): string {
  // Deterministic non-cryptographic 64-bit hex fingerprint seed for browser/Node portability
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `loc_${hex1}${hex2}`;
}

function strictNonNegInt(value: unknown, max: number): number | null {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) {
    return null;
  }
  return Math.floor(value);
}

export function getLocalMigrationMarker(
  storageOverride?: Storage | null
): LocalMigrationMarker | null {
  const storage = storageOverride !== undefined ? storageOverride : getSafeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(MIGRATION_MARKER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    if (
      parsed.version !== 1 ||
      typeof parsed.playerId !== 'string' ||
      typeof parsed.fingerprintSeed !== 'string' ||
      typeof parsed.serverFingerprint !== 'string' ||
      typeof parsed.migratedAt !== 'string'
    ) {
      return null;
    }
    return {
      version: 1,
      playerId: parsed.playerId,
      fingerprintSeed: parsed.fingerprintSeed,
      serverFingerprint: parsed.serverFingerprint,
      migratedAt: parsed.migratedAt,
      importedGames: safeNonNegativeInt(parsed.importedGames, 0),
    };
  } catch {
    return null;
  }
}

export function saveLocalMigrationMarker(
  marker: LocalMigrationMarker,
  storageOverride?: Storage | null
): void {
  const storage = storageOverride !== undefined ? storageOverride : getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(MIGRATION_MARKER_KEY, JSON.stringify(marker));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearLocalMigrationMarker(storageOverride?: Storage | null): void {
  const storage = storageOverride !== undefined ? storageOverride : getSafeStorage();
  if (!storage) return;
  try {
    storage.removeItem(MIGRATION_MARKER_KEY);
  } catch {
    // Ignore
  }
}

export function inspectLocalStatsForMigration(
  playerId?: string | null,
  storageOverride?: Storage | null
): LocalMigrationInspection {
  const storage = storageOverride !== undefined ? storageOverride : getSafeStorage();
  if (!storage) {
    return {
      status: 'empty',
      hasMigratableData: false,
      reason: 'Almacenamiento local no disponible en este entorno.',
    };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(STATS_KEY);
  } catch {
    return {
      status: 'empty',
      hasMigratableData: false,
      reason: 'No se pudo leer el almacenamiento local.',
    };
  }

  if (!raw || !raw.trim()) {
    return {
      status: 'empty',
      hasMigratableData: false,
      reason: 'No hay estadísticas locales guardadas para migrar.',
    };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupt',
      hasMigratableData: false,
      reason: 'El archivo local de estadísticas contiene JSON corrupto y no se importará.',
    };
  }

  if (!isPlainObject(parsedRaw)) {
    return {
      status: 'corrupt',
      hasMigratableData: false,
      reason: 'Formato de estadísticas locales corrupto.',
    };
  }

  const isLegacy =
    parsedRaw.infiniteGamesPlayed === undefined || parsedRaw.topicStats === undefined;
  const sourceVersion: 'v1' | 'legacy_v0' = isLegacy ? 'legacy_v0' : 'v1';

  const gamesPlayed = strictNonNegInt(parsedRaw.gamesPlayed, 100_000);
  const gamesCompleted = strictNonNegInt(parsedRaw.gamesCompleted, 100_000);
  const bestScore = strictNonNegInt(parsedRaw.bestScore, 5_000_000);
  const totalScoreAccumulated = strictNonNegInt(
    parsedRaw.totalScoreAccumulated,
    500_000_000
  );
  const totalQuestionsAnswered = strictNonNegInt(
    parsedRaw.totalQuestionsAnswered,
    2_000_000
  );
  const totalQuestionsCorrect = strictNonNegInt(
    parsedRaw.totalQuestionsCorrect,
    2_000_000
  );
  const bestStreak = strictNonNegInt(parsedRaw.bestStreak, 500);
  const maxLevelRecord = strictNonNegInt(parsedRaw.maxLevelRecord, 7);
  const infiniteGamesPlayed = strictNonNegInt(parsedRaw.infiniteGamesPlayed, 100_000);
  const infiniteBestFloor = strictNonNegInt(parsedRaw.infiniteBestFloor, 500);
  const infiniteBestScore = strictNonNegInt(parsedRaw.infiniteBestScore, 5_000_000);
  const infiniteTotalFloorsCleared = strictNonNegInt(
    parsedRaw.infiniteTotalFloorsCleared,
    2_000_000
  );

  if (
    gamesPlayed === null ||
    gamesCompleted === null ||
    bestScore === null ||
    totalScoreAccumulated === null ||
    totalQuestionsAnswered === null ||
    totalQuestionsCorrect === null ||
    bestStreak === null ||
    maxLevelRecord === null ||
    infiniteGamesPlayed === null ||
    infiniteBestFloor === null ||
    infiniteBestScore === null ||
    infiniteTotalFloorsCleared === null ||
    gamesCompleted > gamesPlayed
  ) {
    return {
      status: 'corrupt',
      hasMigratableData: false,
      reason: 'Las estadísticas locales contienen valores numéricos corruptos o incoherentes.',
    };
  }

  if (gamesPlayed === 0 && bestScore === 0 && infiniteGamesPlayed === 0) {
    return {
      status: 'empty',
      hasMigratableData: false,
      reason: 'Aún no hay partidas locales registradas para migrar.',
    };
  }

  const sanitizedTopics: LocalMigrationPayload['stats']['topicStats'] = {};
  if (isPlainObject(parsedRaw.topicStats)) {
    for (const [topicId, rawTopic] of Object.entries(parsedRaw.topicStats)) {
      if (!isPlainObject(rawTopic)) continue;
      const plays = strictNonNegInt(rawTopic.plays, 100_000);
      const completions = strictNonNegInt(rawTopic.completions, 100_000);
      const tBest = strictNonNegInt(rawTopic.bestScore, 5_000_000);
      if (plays === null || completions === null || tBest === null) {
        return {
          status: 'corrupt',
          hasMigratableData: false,
          reason: 'Las estadísticas por temática locales están dañadas.',
        };
      }
      sanitizedTopics[topicId] = {
        topicId,
        topicName:
          typeof rawTopic.topicName === 'string' && rawTopic.topicName.trim()
            ? rawTopic.topicName.trim().slice(0, 80)
            : topicId,
        plays,
        completions: Math.min(completions, plays),
        bestScore: tBest,
      };
    }
  }

  const sanitizedMatches: LocalMigrationPayload['stats']['recentMatches'] = [];
  if (Array.isArray(parsedRaw.recentMatches)) {
    for (const entry of parsedRaw.recentMatches.slice(0, 20)) {
      if (!isPlainObject(entry)) {
        return {
          status: 'corrupt',
          hasMigratableData: false,
          reason: 'El historial reciente local contiene entradas corruptas.',
        };
      }
      const score = strictNonNegInt(entry.score, 5_000_000);
      const correctCount = strictNonNegInt(entry.correctCount, 500);
      const maxLvl = strictNonNegInt(
        entry.maxLevelReached ?? entry.correctCount,
        500
      );
      if (score === null || correctCount === null || maxLvl === null) {
        return {
          status: 'corrupt',
          hasMigratableData: false,
          reason: 'El historial reciente local contiene valores fuera de rango.',
        };
      }
      sanitizedMatches.push({
        gameMode: entry.gameMode === 'infinite' ? 'infinite' : 'classic',
        ...(typeof entry.topicId === 'string' && entry.topicId.trim()
          ? { topicId: entry.topicId.trim().slice(0, 64) }
          : {}),
        topicName:
          typeof entry.topicName === 'string' && entry.topicName.trim()
            ? entry.topicName.trim().slice(0, 80)
            : 'Anime',
        score,
        correctCount,
        maxLevelReached: maxLvl,
        rank:
          typeof entry.rank === 'string' ? entry.rank.trim().slice(0, 40) : '',
        completedTower: Boolean(entry.completedTower),
        playedAt:
          typeof entry.playedAt === 'string' &&
          Number.isFinite(Date.parse(entry.playedAt))
            ? new Date(Date.parse(entry.playedAt)).toISOString()
            : new Date().toISOString(),
      });
    }
  }

  const fingerprintSeed = computeStableSeed(
    JSON.stringify({
      sourceVersion,
      gamesPlayed,
      gamesCompleted,
      bestScore,
      totalScoreAccumulated,
      totalQuestionsAnswered,
      totalQuestionsCorrect,
      infiniteGamesPlayed,
      infiniteBestFloor,
    })
  );

  const payload: LocalMigrationPayload = {
    sourceVersion,
    fingerprintSeed,
    stats: {
      gamesPlayed,
      gamesCompleted,
      bestScore,
      totalScoreAccumulated,
      totalQuestionsAnswered,
      totalQuestionsCorrect,
      bestStreak,
      maxLevelRecord,
      infiniteGamesPlayed,
      infiniteBestFloor,
      infiniteBestScore,
      infiniteTotalFloorsCleared,
      topicStats: sanitizedTopics,
      recentMatches: sanitizedMatches,
    },
  };

  const marker = getLocalMigrationMarker(storage);
  if (
    marker &&
    marker.fingerprintSeed === fingerprintSeed &&
    (!playerId || marker.playerId === playerId)
  ) {
    return {
      status: 'already_migrated',
      hasMigratableData: false,
      marker,
      payload,
      reason: 'Este progreso local ya fue sincronizado anteriormente con tu cuenta.',
    };
  }

  return {
    status: 'ready',
    hasMigratableData: true,
    marker,
    payload,
  };
}

