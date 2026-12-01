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

export function loadPlayerStats(): PlayerStats {
  const storage = getSafeStorage();
  if (!storage) return createEmptyStats();
  try {
    const raw = storage.getItem(STATS_KEY);
    if (!raw) return createEmptyStats();
    const parsed = JSON.parse(raw) as Partial<PlayerStats>;
    return {
      ...createEmptyStats(),
      ...parsed,
      topicStats: parsed.topicStats ?? {},
      recentMatches: Array.isArray(parsed.recentMatches)
        ? parsed.recentMatches
        : [],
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
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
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
    const map = JSON.parse(raw) as Record<string, string[]>;
    return Array.isArray(map[topicId]) ? map[topicId] : [];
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
    const map: Record<string, string[]> = raw ? JSON.parse(raw) : {};
    const existing = Array.isArray(map[topicId]) ? map[topicId] : [];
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
    const parsed = JSON.parse(raw) as Partial<VersusSessionState>;
    const pref =
      parsed.startingPreference === 'red' ||
      parsed.startingPreference === 'blue' ||
      parsed.startingPreference === 'random'
        ? parsed.startingPreference
        : DEFAULT_VERSUS_SESSION.startingPreference;
    return {
      redName: sanitizeTeamName(parsed.redName ?? '', 'Equipo Rojo'),
      blueName: sanitizeTeamName(parsed.blueName ?? '', 'Equipo Azul'),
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
    const parsed = JSON.parse(raw) as Partial<SurvivalConfig>;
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

    return {
      playerCount: count,
      playerNames,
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
