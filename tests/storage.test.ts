import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearPlayerStats,
  createEmptyStats,
  DEFAULT_SETTINGS,
  DEFAULT_SURVIVAL_CONFIG,
  DEFAULT_VERSUS_SESSION,
  loadPlayerStats,
  loadRecentQuestionIds,
  loadSettings,
  loadSurvivalConfig,
  loadVersusSession,
  recordRecentQuestions,
  recordVersusWin,
  resetVersusScoreboard,
  saveGameSummary,
  saveSettings,
  saveSurvivalConfig,
  saveVersusSession,
} from '../src/game/storage';
import type { GameSummary } from '../src/game/types';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  public throwOnSet = false;

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw new Error('QuotaExceededError');
    }
    this.store.set(key, String(value));
  }
}

function makeSummary(overrides: Partial<GameSummary> = {}): GameSummary {
  return {
    gameMode: 'classic',
    topicId: 'naruto',
    topicName: 'Naruto',
    topicMode: 'franchise',
    totalScore: 2100,
    correctCount: 7,
    failedCount: 0,
    unreachedCount: 0,
    successRate: 100,
    totalTimeSeconds: 70,
    bestStreak: 7,
    maxLevelReached: 7,
    completedTower: true,
    rank: 'Leyenda Otaku',
    outcomes: [],
    playedAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

describe('Área D — Almacenamiento local, datos corruptos y compatibilidad', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    (globalThis as { window?: unknown }).window = { localStorage: storage };
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('devuelve valores seguros por defecto cuando no existe window ni localStorage', () => {
    delete (globalThis as { window?: unknown }).window;

    expect(loadPlayerStats()).toEqual(createEmptyStats());
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(loadVersusSession()).toEqual(DEFAULT_VERSUS_SESSION);
    expect(loadSurvivalConfig()).toEqual(DEFAULT_SURVIVAL_CONFIG);
    expect(loadRecentQuestionIds('naruto')).toEqual([]);
  });

  it('guarda, acumula, recupera y limpia estadísticas de Classic e Infinite', () => {
    const afterClassic = saveGameSummary(makeSummary());
    expect(afterClassic.gamesPlayed).toBe(1);
    expect(afterClassic.gamesCompleted).toBe(1);
    expect(afterClassic.bestScore).toBe(2100);
    expect(afterClassic.maxLevelRecord).toBe(7);
    expect(afterClassic.infiniteGamesPlayed).toBe(0);

    const afterInfinite = saveGameSummary(
      makeSummary({
        gameMode: 'infinite',
        topicId: 'one-piece',
        topicName: 'One Piece',
        totalScore: 3400,
        correctCount: 10,
        failedCount: 1,
        maxLevelReached: 10,
        completedTower: false,
        rank: 'Maestro del Anime',
      })
    );
    expect(afterInfinite.gamesPlayed).toBe(2);
    expect(afterInfinite.gamesCompleted).toBe(1);
    expect(afterInfinite.infiniteGamesPlayed).toBe(1);
    expect(afterInfinite.infiniteBestFloor).toBe(10);
    expect(afterInfinite.infiniteBestScore).toBe(3400);
    expect(afterInfinite.infiniteTotalFloorsCleared).toBe(10);
    expect(afterInfinite.recentMatches).toHaveLength(2);

    const reloaded = loadPlayerStats();
    expect(reloaded).toEqual(afterInfinite);

    const cleared = clearPlayerStats();
    expect(cleared).toEqual(createEmptyStats());
    expect(loadPlayerStats()).toEqual(createEmptyStats());
  });

  it('persiste ajustes saneando rangos de volumen y umbral de confianza', () => {
    saveSettings({
      ...DEFAULT_SETTINGS,
      soundEnabled: false,
      musicEnabled: true,
      musicVolume: 5,
      masterMuted: true,
      timeoutMode: 'continue',
      confidenceThreshold: 0.99,
      useAiGeneration: false,
    });

    const loaded = loadSettings();
    expect(loaded.soundEnabled).toBe(false);
    expect(loaded.musicVolume).toBe(1);
    expect(loaded.masterMuted).toBe(true);
    expect(loaded.timeoutMode).toBe('continue');
    expect(loaded.confidenceThreshold).toBe(0.9);
    expect(loaded.useAiGeneration).toBe(false);
  });

  it('mantiene historial de preguntas recientes acotado a 28 entradas', () => {
    const ids = Array.from({ length: 35 }, (_, i) => `q-${i + 1}`);
    recordRecentQuestions('naruto', ids);
    const loaded = loadRecentQuestionIds('naruto');
    expect(loaded).toHaveLength(28);
    expect(loaded[0]).toBe('q-1');
  });

  it('persiste configuraciones de Versus y Survival y resetea el marcador Versus', () => {
    saveVersusSession({
      ...DEFAULT_VERSUS_SESSION,
      redName: '   Akatsuki   ',
      blueName: '   ',
      startingPreference: 'blue',
    });
    const afterWin = recordVersusWin('red', 'blue');
    expect(afterWin.redName).toBe('Akatsuki');
    expect(afterWin.blueName).toBe('Equipo Azul');
    expect(afterWin.redWins).toBe(1);
    expect(afterWin.matchesPlayed).toBe(1);

    const reset = resetVersusScoreboard(afterWin);
    expect(reset.redWins).toBe(0);
    expect(reset.blueWins).toBe(0);
    expect(reset.matchesPlayed).toBe(0);

    saveSurvivalConfig({
      playerCount: 4,
      playerNames: ['Luffy', 'Zoro', 'Nami', 'Sanji'],
      initialLives: 99,
      poolFilter: 'franchise',
      orderMode: 'random',
    });
    const surv = loadSurvivalConfig();
    expect(surv.playerCount).toBe(4);
    expect(surv.initialLives).toBe(5);
    expect(surv.poolFilter).toBe('franchise');
    expect(surv.orderMode).toBe('random');
  });

  it('resiste JSON corrupto, arreglos, nulos, tipos inválidos y errores de cuota', () => {
    storage.setItem('anime_tower_stats_v1', '{broken-json');
    expect(loadPlayerStats()).toEqual(createEmptyStats());

    storage.setItem('anime_tower_stats_v1', 'null');
    expect(loadPlayerStats()).toEqual(createEmptyStats());

    storage.setItem('anime_tower_stats_v1', '[]');
    expect(loadPlayerStats()).toEqual(createEmptyStats());

    storage.setItem(
      'anime_tower_stats_v1',
      JSON.stringify({
        gamesPlayed: 'corrupt',
        bestScore: -999,
        successRate: 999,
        topicStats: ['bad'],
        recentMatches: ['not-an-object', { topicName: 'Naruto', score: 100 }],
      })
    );
    const sanitizedStats = loadPlayerStats();
    expect(sanitizedStats.gamesPlayed).toBe(0);
    expect(sanitizedStats.bestScore).toBe(0);
    expect(sanitizedStats.successRate).toBe(100);
    expect(sanitizedStats.topicStats).toEqual({});
    expect(sanitizedStats.recentMatches).toHaveLength(1);

    storage.setItem('anime_tower_settings_v1', 'null');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    storage.setItem('anime_tower_question_history_v1', 'null');
    expect(loadRecentQuestionIds('naruto')).toEqual([]);
    recordRecentQuestions('naruto', ['q-1']);
    expect(loadRecentQuestionIds('naruto')).toEqual(['q-1']);

    storage.setItem('anime_tower_versus_v1', '"string-corrupt"');
    expect(loadVersusSession()).toEqual(DEFAULT_VERSUS_SESSION);

    storage.setItem('anime_tower_survival_v1', '[]');
    expect(loadSurvivalConfig()).toEqual(DEFAULT_SURVIVAL_CONFIG);

    // Errores de cuota no lanzan excepciones
    storage.throwOnSet = true;
    expect(() => saveGameSummary(makeSummary())).not.toThrow();
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(() => recordRecentQuestions('naruto', ['q-2'])).not.toThrow();
  });

  it('mantiene compatibilidad hacia atrás con datos antiguos sin campos de Modo Infinito', () => {
    const legacyStats = {
      gamesPlayed: 5,
      gamesCompleted: 3,
      bestScore: 1950,
      totalScoreAccumulated: 7000,
      averageScore: 1400,
      totalQuestionsAnswered: 35,
      totalQuestionsCorrect: 28,
      successRate: 80,
      bestStreak: 7,
      maxLevelRecord: 7,
      topicStats: {
        naruto: {
          topicId: 'naruto',
          topicName: 'Naruto',
          plays: 5,
          completions: 3,
          bestScore: 1950,
        },
      },
      recentMatches: [],
    };
    storage.setItem('anime_tower_stats_v1', JSON.stringify(legacyStats));

    const loaded = loadPlayerStats();
    expect(loaded.gamesPlayed).toBe(5);
    expect(loaded.bestScore).toBe(1950);
    expect(loaded.infiniteGamesPlayed).toBe(0);
    expect(loaded.infiniteBestFloor).toBe(0);
    expect(loaded.topicStats.naruto?.bestScore).toBe(1950);
  });
});
