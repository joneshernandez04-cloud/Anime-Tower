import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_TOPICS, CATEGORY_TOPICS, FRANCHISE_TOPICS, searchTopics } from './catalog';
import {
  findUsedCollision,
  normalizeAnswerText,
  validateAnswerLocally,
} from './matcher';
import {
  analyzeAnswerHistory,
  countUnusedEscapes,
  getMaxUnusedEscapesForFloor,
  getMinUnusedEscapesForFloor,
  haveNearIdenticalAnswerSet,
  isBroadOrGeneralPrompt,
  isConceptuallyDuplicateQuestion,
  isNearDuplicatePrompt,
  isNumericOrFloorPrompt,
  pruneAndValidateCandidateAnswers,
  selectThematicDatabaseQuestion,
  validateInfinitePromptQuality,
} from './infiniteEngine';
import {
  buildInfiniteLocalFallbackQuestion,
  buildInfiniteSeedQuestions,
  buildLocalTowerQuestions,
  getRegisteredBankTopicIds,
  getThematicQuestionPool,
  mergeUniqueUpcomingQuestions,
  selectPredictiveFloor7Question,
} from './questionBank';
import {
  assignPlayerRank,
  buildGameSummary,
  calculateLevelScore,
  calculateSpeedBonus,
  getBasePointsForLevel,
  getDifficultyForLevel,
  getInfiniteTrapTier,
  INFINITE_SEED_FLOORS,
  LOCAL_BANK_MAX_FLOOR,
  QUESTION_TIME_LIMIT_SECONDS,
} from './scoring';
import {
  getFinialFrames,
  getTowerTheme,
  TOWER_THEMES,
} from '../pixel/towerThemes';
import {
  applySummaryToStats,
  applyVersusWin,
  createEmptyStats,
  DEFAULT_SURVIVAL_CONFIG,
  DEFAULT_VERSUS_SESSION,
  resetVersusScoreboard,
  resolveStartingTeam,
  sanitizeTeamName,
} from './storage';
import {
  applySurvivalLifeLoss,
  buildSurvivalPodium,
  createSurvivalPlayers,
  getAvailableSurvivalTopics,
  getNextLivingPlayerIndex,
} from './survivalEngine';
import type {
  LevelOutcome,
  TowerQuestion,
  UsedAnswerRecord,
  ValidationResult,
} from './types';
import { RoomManager, type RoomSocketLike } from '../server/roomManager';
import {
  buildThinkingConfigForModel,
  classifyGeminiError,
  extractJsonObjectText,
  getGeminiHealthDiagnostics,
  rankDiscoveredGeminiModels,
  resetGeminiRuntimeStateForTests,
  runAcrossModels,
  sanitizeErrorSummary,
} from '../server/geminiService';
import type { ServerRoomMessage } from './roomTypes';
import {
  clampMusicVolume,
  DEFAULT_AUDIO_SETTINGS,
  sanitizeAudioSettings,
} from '../audio/audio-settings';
import {
  getMenuThemeTrack,
  MusicManager,
} from '../audio/music-manager';
import {
  getTrackLoopDurationSeconds,
  getTrackTotalSteps,
  noteToFreq,
} from '../audio/types';
import { DEFAULT_SETTINGS } from './storage';

test('catalog includes all 19 genres/categories and 17 franchises (including JoJo, excluding removed topics) and cultura-general has no director questions', () => {
  assert.equal(CATEGORY_TOPICS.length, 19);
  assert.equal(FRANCHISE_TOPICS.length, 17);
  assert.equal(ALL_TOPICS.length, 36);

  const removedIds = [
    'death-note',
    'tokyo-ghoul',
    'shojo',
    'josei',
    'estudios-animacion',
    'opening-ending',
  ];
  const registeredIds = new Set(getRegisteredBankTopicIds());
  for (const removedId of removedIds) {
    assert.equal(registeredIds.has(removedId), false, `"${removedId}" must not be registered`);
    assert.equal(
      ALL_TOPICS.some((t) => t.id === removedId),
      false,
      `"${removedId}" must not exist in ALL_TOPICS`
    );
  }

  const culturaPool = getThematicQuestionPool('cultura-general');
  for (const q of culturaPool) {
    assert.equal(
      /\bdirector(?:es|as?)?\b/i.test(`${q.prompt} ${q.referenceNotes}`),
      false,
      `Cultura general question "${q.id}" must not reference directors: "${q.prompt}"`
    );
  }

  for (const topic of ALL_TOPICS) {
    assert.ok(
      registeredIds.has(topic.id),
      `Missing curated 7-level bank for topic "${topic.id}"`
    );
    const tower = buildLocalTowerQuestions(topic.id);
    assert.equal(
      tower.length,
      7,
      `Topic "${topic.id}" should produce exactly 7 levels`
    );
    for (let lvl = 1; lvl <= 7; lvl += 1) {
      const q = tower[lvl - 1];
      assert.equal(q.level, lvl);
      assert.ok(
        q.mostObviousAnswer.length > 0,
        `Topic "${topic.id}" level ${lvl} needs mostObviousAnswer`
      );
      const minAnswers = lvl <= 4 ? 4 : 2;
      assert.ok(
        q.knownAnswers.length >= minAnswers,
        `Topic "${topic.id}" level ${lvl} needs at least ${minAnswers} curated answers`
      );
    }

    // Every topic must have at least 2 planned Bait (L1-L3) -> Trap (L5-L7) chains
    const earlyObviousIds = new Set(
      tower.filter((q) => q.level <= 3).map((q) => q.mostObviousCanonicalId)
    );
    const trapCount = tower
      .filter((q) => q.level >= 5)
      .filter((q) => earlyObviousIds.has(q.mostObviousCanonicalId)).length;
    assert.ok(
      trapCount >= 2,
      `Topic "${topic.id}" has only ${trapCount} planned traps (expected >= 2)`
    );
  }
});

test('searchTopics filters franchises case-insensitively and accent-insensitively', () => {
  const results = searchTopics(FRANCHISE_TOPICS, 'shingeki');
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 'attack-on-titan');

  const frieren = searchTopics(FRANCHISE_TOPICS, 'frieren');
  assert.equal(frieren.length, 1);
  assert.equal(frieren[0].id, 'frieren');
});

test('progressive difficulty and base points scale cleanly from level 1 to 7', () => {
  assert.equal(getDifficultyForLevel(1), 'Fácil');
  assert.equal(getDifficultyForLevel(4), 'Intermedio');
  assert.equal(getDifficultyForLevel(7), 'Muy difícil');

  const l1 = calculateLevelScore(1, 20);
  assert.equal(l1.basePoints, 100);
  assert.equal(l1.speedBonus, 40);
  assert.equal(l1.totalPoints, 140);

  const l7 = calculateLevelScore(7, 10);
  assert.equal(l7.basePoints, 500);
  assert.equal(l7.speedBonus, 20);
  assert.equal(l7.totalPoints, 520);
});

test('alias matching and canonical entity duplicate prevention block reuse of same character', () => {
  const narutoTower = buildLocalTowerQuestions('naruto');
  const q1 = narutoTower[0]; // Konoha ninja
  const q5 = narutoTower[4]; // Kurama Jinchuriki trap (most obvious: Naruto Uzumaki)
  const q6 = narutoTower[5]; // Non-Uchiha Sharingan trap (most obvious: Kakashi Hatake)

  const res1 = validateAnswerLocally('Naruto Uzumaki', q1, []);
  assert.ok(res1);
  assert.equal(res1.isValid, true);
  assert.equal(res1.canonicalAnswer, 'Naruto Uzumaki');

  const used: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: res1.canonicalId,
      canonicalName: res1.canonicalAnswer,
      rawInput: 'Naruto Uzumaki',
      aliases: ['Naruto', 'Uzumaki Naruto', 'Uzumaki'],
    },
  ];

  // Reusing "Naruto" or "Uzumaki" or "Uzumaki Naruto" on Level 5 trap must be rejected as alreadyUsed
  for (const variant of ['Naruto', 'uzumaki', 'Uzumaki Naruto', 'naruto uzumaki']) {
    const dup = validateAnswerLocally(variant, q5, used);
    assert.ok(dup, `Expected local duplicate check for "${variant}"`);
    assert.equal(dup.isValid, false);
    assert.equal(dup.alreadyUsed, true);
  }

  // Typo tolerance on valid unused entity on Level 6
  const kakashiRes = validateAnswerLocally('Kakashy', q6, used);
  assert.ok(kakashiRes);
  assert.equal(kakashiRes.isValid, true);
  assert.equal(kakashiRes.canonicalAnswer, 'Kakashi Hatake');

  // Direct collision helper with accents/punctuation
  assert.equal(normalizeAnswerText('  Tōshirō Hitsugaya! '), 'toshiro hitsugaya');
  const col = findUsedCollision('Naruto', used);
  assert.ok(col);
  assert.equal(col.canonicalName, 'Naruto Uzumaki');
});

test('strategic recap detects One Piece Luffy L1->L5 trap regret, celebrates trap escapes, and conceals unreached levels', () => {
  const opTower = buildLocalTowerQuestions('one-piece');
  assert.equal(opTower[0].mostObviousAnswer, 'Monkey D. Luffy');
  assert.equal(opTower[4].mostObviousAnswer, 'Monkey D. Luffy');

  // Scenario A: Player spends "Luffy" on Level 1, reaches Level 5, and fails on timeout
  const used: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      rawInput: 'Luffy',
      aliases: ['Luffy', 'Mugiwara'],
    },
    {
      level: 2,
      canonicalId: 'dracule-mihawk',
      canonicalName: 'Dracule Mihawk',
      rawInput: 'Mihawk',
      aliases: ['Mihawk'],
    },
    {
      level: 3,
      canonicalId: 'kaido',
      canonicalName: 'Kaido',
      rawInput: 'Kaido',
      aliases: [],
    },
    {
      level: 4,
      canonicalId: 'portgas-d-ace',
      canonicalName: 'Portgas D. Ace',
      rawInput: 'Ace',
      aliases: ['Ace'],
    },
  ];

  const outcomes: LevelOutcome[] = [
    {
      level: 1,
      prompt: opTower[0].prompt,
      difficulty: opTower[0].difficulty,
      status: 'completed',
      acceptedAnswer: 'Monkey D. Luffy',
      timeUsedSeconds: 4,
      timeRemainingSeconds: 21,
      basePoints: 100,
      speedBonus: 42,
      totalPoints: 142,
      attempts: 1,
    },
    {
      level: 2,
      prompt: opTower[1].prompt,
      difficulty: opTower[1].difficulty,
      status: 'completed',
      acceptedAnswer: 'Dracule Mihawk',
      timeUsedSeconds: 6,
      timeRemainingSeconds: 19,
      basePoints: 150,
      speedBonus: 38,
      totalPoints: 188,
      attempts: 1,
    },
    {
      level: 3,
      prompt: opTower[2].prompt,
      difficulty: opTower[2].difficulty,
      status: 'completed',
      acceptedAnswer: 'Kaido',
      timeUsedSeconds: 7,
      timeRemainingSeconds: 18,
      basePoints: 200,
      speedBonus: 36,
      totalPoints: 236,
      attempts: 1,
    },
    {
      level: 4,
      prompt: opTower[3].prompt,
      difficulty: opTower[3].difficulty,
      status: 'completed',
      acceptedAnswer: 'Portgas D. Ace',
      timeUsedSeconds: 8,
      timeRemainingSeconds: 17,
      basePoints: 250,
      speedBonus: 34,
      totalPoints: 284,
      attempts: 1,
    },
    {
      level: 5,
      prompt: opTower[4].prompt,
      difficulty: opTower[4].difficulty,
      status: 'failed',
      timeUsedSeconds: 25,
      timeRemainingSeconds: 0,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: 2,
    },
    {
      level: 6,
      prompt: opTower[5].prompt,
      difficulty: opTower[5].difficulty,
      status: 'unreached',
      timeUsedSeconds: 0,
      timeRemainingSeconds: QUESTION_TIME_LIMIT_SECONDS,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: 0,
    },
    {
      level: 7,
      prompt: opTower[6].prompt,
      difficulty: opTower[6].difficulty,
      status: 'unreached',
      timeUsedSeconds: 0,
      timeRemainingSeconds: QUESTION_TIME_LIMIT_SECONDS,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: 0,
    },
  ];

  const summary = buildGameSummary({
    topicId: 'one-piece',
    topicName: 'One Piece',
    topicMode: 'franchise',
    outcomes,
    questions: opTower,
    usedAnswers: used,
  });

  // Prominent trap regret message triggered on Level 5 referencing Level 1 Luffy
  assert.ok(summary.primaryTrapRegret);
  assert.equal(summary.primaryTrapRegret.level, 5);
  assert.equal(summary.primaryTrapRegret.usedAtLevel, 1);
  assert.equal(summary.primaryTrapRegret.mostObviousAnswer, 'Monkey D. Luffy');
  assert.ok(summary.primaryTrapRegret.message.includes('Monkey D. Luffy'));
  assert.ok(summary.primaryTrapRegret.message.includes('nivel 1'));

  // Level 5 reveals escape alternatives (Katakuri, Bellamy, Bonney)
  const l5 = summary.outcomes[4];
  assert.equal(l5.mostObviousAnswer, 'Monkey D. Luffy');
  assert.ok(l5.alternativeAnswers && l5.alternativeAnswers.includes('Charlotte Katakuri'));

  // Levels 6 and 7 are concealed so future runs stay unspoiled
  for (const unreached of [summary.outcomes[5], summary.outcomes[6]]) {
    assert.equal(unreached.status, 'unreached');
    assert.equal(unreached.prompt, '');
    assert.equal(unreached.mostObviousAnswer, undefined);
    assert.equal(unreached.alternativeAnswers, undefined);
  }

  // Scenario B: Player escapes the Level 5 trap by answering Charlotte Katakuri
  const escapeOutcomes = outcomes.map((o) =>
    o.level === 5
      ? { ...o, status: 'completed' as const, acceptedAnswer: 'Charlotte Katakuri', totalPoints: 320 }
      : o
  );
  const escapeSummary = buildGameSummary({
    topicId: 'one-piece',
    topicName: 'One Piece',
    topicMode: 'franchise',
    outcomes: escapeOutcomes,
    questions: opTower,
    usedAnswers: used,
  });
  assert.equal(escapeSummary.primaryTrapRegret, undefined);
  assert.equal(escapeSummary.outcomes[4].escapedTrap, true);
  assert.equal(escapeSummary.outcomes[4].mostObviousUsedAtLevel, 1);
});

test('ranks and summary statistics calculate accurately for full and partial runs', () => {
  assert.equal(assignPlayerRank(2150, 7, true), 'Leyenda Otaku');
  assert.equal(assignPlayerRank(1950, 7, true), 'Maestro del Anime');
  assert.equal(assignPlayerRank(950, 4, false), 'Especialista');
  assert.equal(assignPlayerRank(320, 2, false), 'Explorador');
  assert.equal(assignPlayerRank(100, 1, false), 'Aprendiz');

  const outcomes: LevelOutcome[] = [
    {
      level: 1,
      prompt: 'Q1',
      difficulty: 'Fácil',
      status: 'completed',
      acceptedAnswer: 'Kakashi Hatake',
      timeUsedSeconds: 5,
      timeRemainingSeconds: 20,
      basePoints: 100,
      speedBonus: 40,
      totalPoints: 140,
      attempts: 1,
    },
    {
      level: 2,
      prompt: 'Q2',
      difficulty: 'Fácil',
      status: 'completed',
      acceptedAnswer: 'Jiraiya',
      timeUsedSeconds: 8,
      timeRemainingSeconds: 17,
      basePoints: 150,
      speedBonus: 34,
      totalPoints: 184,
      attempts: 1,
    },
    {
      level: 3,
      prompt: 'Q3',
      difficulty: 'Fácil-intermedio',
      status: 'failed',
      timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
      timeRemainingSeconds: 0,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: 2,
    },
    ...([4, 5, 6, 7] as const).map((level) => ({
      level,
      prompt: `Q${level}`,
      difficulty: getDifficultyForLevel(level),
      status: 'unreached' as const,
      timeUsedSeconds: 0,
      timeRemainingSeconds: QUESTION_TIME_LIMIT_SECONDS,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: 0,
    })),
  ];

  const summary = buildGameSummary({
    topicId: 'naruto',
    topicName: 'Naruto',
    topicMode: 'franchise',
    outcomes,
  });

  assert.equal(summary.totalScore, 324);
  assert.equal(summary.correctCount, 2);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.unreachedCount, 4);
  assert.equal(summary.bestStreak, 2);
  assert.equal(summary.maxLevelReached, 2);
  assert.equal(summary.completedTower, false);
  assert.equal(summary.rank, 'Explorador');

  const stats = applySummaryToStats(createEmptyStats(), summary);
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(stats.gamesCompleted, 0);
  assert.equal(stats.bestScore, 324);
  assert.equal(stats.averageScore, 324);
  assert.equal(stats.bestStreak, 2);
  assert.equal(stats.maxLevelRecord, 2);
  assert.equal(stats.topicStats['naruto'].plays, 1);
});

test('Modo Infinito seeds 6 instant local floors, selects predictive Floor 7, escalates to extreme traps at floor 11+, and tracks infinite records separately', () => {
  assert.equal(INFINITE_SEED_FLOORS, 6);
  assert.equal(LOCAL_BANK_MAX_FLOOR, 7);

  const { seedQuestions } = buildInfiniteSeedQuestions('one-piece');
  assert.equal(seedQuestions.length, 6);
  assert.deepEqual(
    seedQuestions.map((q) => q.level),
    [1, 2, 3, 4, 5, 6]
  );
  assert.equal(seedQuestions[0].trapTier, 'bait');
  assert.equal(seedQuestions[3].trapTier, 'tactical');
  assert.ok(
    seedQuestions.every((q) => !q.closedCanonicalPool),
    'Floors 1–6 seed questions must preserve closed-pool traps for Floor 7+'
  );

  // Escalation tiers & extreme floor 11+
  assert.equal(getInfiniteTrapTier(1), 'bait');
  assert.equal(getInfiniteTrapTier(4), 'tactical');
  assert.equal(getInfiniteTrapTier(7), 'cornering');
  assert.equal(getInfiniteTrapTier(10), 'cornering');
  assert.equal(getInfiniteTrapTier(11), 'extreme');
  assert.equal(getDifficultyForLevel(10), 'Muy difícil');
  assert.equal(getDifficultyForLevel(11), 'Trampa extrema');
  assert.ok(getBasePointsForLevel(11) > getBasePointsForLevel(7));

  // Predictive Floor 7 targets spent entities with 1–3 remaining valid escapes
  const usedAnswers: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      rawInput: 'Luffy',
      aliases: ['Luffy', 'Mugiwara'],
    },
  ];
  const floor7 = selectPredictiveFloor7Question({
    topicId: 'one-piece',
    usedAnswers,
    askedPrompts: seedQuestions.map((q) => q.prompt),
  });
  assert.equal(floor7.level, 7);
  assert.equal(floor7.trapTier, 'cornering');
  assert.equal(isBroadOrGeneralPrompt(floor7.prompt), false);
  const f7Escapes = countUnusedEscapes(floor7.knownAnswers, usedAnswers);
  assert.ok(f7Escapes >= 1 && f7Escapes <= 3, `Expected 1–3 escapes on Floor 7, got ${f7Escapes}`);

  // Infinite summary with floor 11 extreme trap referencing Floor 1 spent entity
  const extremeQ11: TowerQuestion = {
    id: 'one-piece-inf-11',
    level: 11,
    topicId: 'one-piece',
    topicName: 'One Piece',
    difficulty: 'Trampa extrema',
    trapTier: 'extreme',
    prompt: 'Nombra un personaje que pueda estirar su cuerpo de forma elástica.',
    mostObviousAnswer: 'Monkey D. Luffy',
    mostObviousCanonicalId: 'monkey-d-luffy',
    trapSourceLevel: 1,
    obviousAnswers: ['Monkey D. Luffy', 'Charlotte Katakuri'],
    knownAnswers: [
      {
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        aliases: ['Luffy'],
      },
      {
        canonicalId: 'charlotte-katakuri',
        canonicalName: 'Charlotte Katakuri',
        aliases: ['Katakuri'],
      },
    ],
    referenceNotes: 'Trampa extrema piso 11.',
  };

  const outcomes: LevelOutcome[] = Array.from({ length: 10 }, (_, i) => ({
    level: i + 1,
    prompt: `Pregunta ${i + 1}`,
    difficulty: getDifficultyForLevel(i + 1),
    status: 'completed' as const,
    acceptedAnswer: i === 0 ? 'Monkey D. Luffy' : `Entidad ${i + 1}`,
    timeUsedSeconds: 6,
    timeRemainingSeconds: 19,
    basePoints: getBasePointsForLevel(i + 1),
    speedBonus: 38,
    totalPoints: getBasePointsForLevel(i + 1) + 38,
    attempts: 1,
  }));
  outcomes.push({
    level: 11,
    prompt: extremeQ11.prompt,
    difficulty: 'Trampa extrema',
    status: 'failed',
    timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
    timeRemainingSeconds: 0,
    basePoints: 0,
    speedBonus: 0,
    totalPoints: 0,
    attempts: 2,
  });

  const summary = buildGameSummary({
    gameMode: 'infinite',
    topicId: 'one-piece',
    topicName: 'One Piece',
    topicMode: 'franchise',
    outcomes,
    questions: [...seedQuestions, floor7, extremeQ11],
    usedAnswers,
  });

  assert.equal(summary.gameMode, 'infinite');
  assert.equal(summary.completedTower, false);
  assert.equal(summary.maxLevelReached, 10);
  assert.equal(summary.correctCount, 10);
  assert.equal(summary.unreachedCount, 0);
  assert.ok(summary.primaryTrapRegret);
  assert.equal(summary.primaryTrapRegret.level, 11);
  assert.equal(summary.primaryTrapRegret.usedAtLevel, 1);
  assert.ok(summary.primaryTrapRegret.message.includes('piso 1'));

  const stats = applySummaryToStats(createEmptyStats(), summary);
  assert.equal(stats.infiniteGamesPlayed, 1);
  assert.equal(stats.infiniteBestFloor, 10);
  assert.equal(stats.infiniteBestScore, summary.totalScore);
  assert.equal(stats.infiniteTotalFloorsCleared, 10);
  // Classic 7-level record must remain untouched by infinite runs
  assert.equal(stats.maxLevelRecord, 0);
});

test('Modo Infinito high-floor fallback never includes "Piso X:" prefixes and never repeats prompts across 25+ floors', () => {
  for (const topicId of ['dragon-ball', 'frieren', 'shonen']) {
    const { seedQuestions } = buildInfiniteSeedQuestions(topicId);
    const askedPrompts = seedQuestions.map((q) => q.prompt);
    const usedAnswers: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'son-goku',
        canonicalName: 'Son Goku',
        rawInput: 'Goku',
        aliases: ['Goku'],
      },
      {
        level: 2,
        canonicalId: 'vegeta',
        canonicalName: 'Vegeta',
        rawInput: 'Vegeta',
        aliases: [],
      },
    ];

    const seenNormalized = new Set(askedPrompts.map(normalizeAnswerText));

    for (let floor = 7; floor <= 28; floor += 1) {
      const q =
        floor === 7
          ? selectPredictiveFloor7Question({
              topicId,
              usedAnswers,
              askedPrompts,
            })
          : buildInfiniteLocalFallbackQuestion({
              topicId,
              targetLevel: floor,
              usedAnswers,
              askedPrompts,
            });

      assert.equal(q.level, floor);
      assert.ok(q.difficultyTag, `Question on floor ${floor} must carry a difficultyTag`);
      assert.equal(
        isNumericOrFloorPrompt(q.prompt),
        false,
        `Prompt for ${topicId} floor ${floor} must be non-numeric and without floor prefix: "${q.prompt}"`
      );
      assert.ok(
        !normalizeAnswerText(q.prompt).includes('que aun no hayas utilizado'),
        `Prompt for ${topicId} floor ${floor} must not use generic filler: "${q.prompt}"`
      );

      const norm = normalizeAnswerText(q.prompt);
      assert.ok(
        !seenNormalized.has(norm),
        `Duplicate prompt generated for ${topicId} at floor ${floor}: "${q.prompt}"`
      );
      seenNormalized.add(norm);
      askedPrompts.push(q.prompt);
    }
  }
});

test('Infinite engine rejects numeric/counting/generic/riddle prompts and analyzes answer history for deliberate traps', () => {
  // Numeric, year, counting, and floor-prefix prompts must be rejected
  assert.equal(isNumericOrFloorPrompt('Piso 15: Nombra un personaje de Dragon Ball.'), true);
  assert.equal(isNumericOrFloorPrompt('¿Cuántos episodios tiene One Piece?'), true);
  assert.equal(isNumericOrFloorPrompt('¿En qué año se estrenó Naruto?'), true);
  assert.equal(
    isNumericOrFloorPrompt('Nombra un anime de Shonen estrenado antes del año 2010.'),
    true
  );
  assert.equal(
    isNumericOrFloorPrompt('Nombra un anime con más de 3 temporadas oficiales.'),
    true
  );

  // Specific anime lore prompts with proper nouns containing numbers must be accepted
  assert.equal(
    isNumericOrFloorPrompt('Nombra un guerrero que haya alcanzado el Super Saiyan 3 de forma canónica.'),
    false
  );
  assert.equal(
    isNumericOrFloorPrompt('Nombra un agente del CP9 que combatió en Enies Lobby.'),
    false
  );

  // Generic filler, single-answer riddles, and near-duplicates must be rejected
  assert.equal(
    validateInfinitePromptQuality(
      'Nombra otro personaje de Dragon Ball que aún no hayas utilizado.',
      []
    ).ok,
    false
  );
  assert.equal(
    validateInfinitePromptQuality(
      'Identifica al único asesino del Universo 6 que domina el Salto Temporal.',
      []
    ).ok,
    false
  );
  assert.equal(
    validateInfinitePromptQuality(
      'Nombra un guerrero que haya alcanzado la transformación de Super Saiyan 3.',
      ['Nombra un guerrero que haya alcanzado la transformación de Super Saiyan 3 de forma canónica.']
    ).ok,
    false
  );

  // Answer history analysis prioritizes untargeted spent entities and computes floor difficulty tags
  const dbPool = getThematicQuestionPool('dragon-ball');
  const history: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'son-goku',
      canonicalName: 'Son Goku',
      rawInput: 'Goku',
      aliases: ['Goku'],
      questionPrompt: 'Nombra un guerrero Saiyan.',
    },
    {
      level: 2,
      canonicalId: 'hit',
      canonicalName: 'Hit',
      rawInput: 'Hit',
      aliases: [],
      questionPrompt: 'Nombra un luchador de otro universo.',
    },
  ];

  const analysis = analyzeAnswerHistory({
    topicId: 'dragon-ball',
    targetFloor: 12,
    usedAnswers: history,
    askedPrompts: [],
    alreadyTargetedIds: ['son-goku'],
    databasePool: dbPool,
  });

  assert.equal(analysis.targetDifficultyTag, 'extremo');
  assert.equal(analysis.priorityTrapTargets[0].canonicalId, 'hit');
  assert.equal(analysis.priorityTrapTargets[0].alreadyTrapped, false);
  assert.ok(analysis.trapDirective.length > 20);

  // Thematic DB selection uses the history analysis to pick an extreme/hard trap targeting "Hit"
  const selected = selectThematicDatabaseQuestion({
    topicId: 'dragon-ball',
    targetFloor: 12,
    databasePool: dbPool,
    usedAnswers: history,
    askedPrompts: [],
    alreadyTargetedIds: ['son-goku'],
  });
  assert.equal(selected.mostObviousCanonicalId, 'hit');
  assert.equal(selected.trapSourceLevel, 2);
  assert.equal(selected.difficultyTag, 'extremo');
  assert.equal(isNumericOrFloorPrompt(selected.prompt), false);
});

test('Infinite factual audit prunes hallucinated One Piece escapes (Brook/Perospero/Katakuri) and enforces floor escape thresholds', () => {
  assert.equal(getMinUnusedEscapesForFloor(3), 5);
  assert.equal(getMinUnusedEscapesForFloor(4), 3);
  assert.equal(getMinUnusedEscapesForFloor(6), 3);
  assert.equal(getMinUnusedEscapesForFloor(7), 1);
  assert.equal(getMinUnusedEscapesForFloor(10), 1);
  assert.equal(getMinUnusedEscapesForFloor(11), 1);

  assert.equal(getMaxUnusedEscapesForFloor(1), null);
  assert.equal(getMaxUnusedEscapesForFloor(6), null);
  assert.equal(getMaxUnusedEscapesForFloor(7), 3);
  assert.equal(getMaxUnusedEscapesForFloor(10), 3);
  assert.equal(getMaxUnusedEscapesForFloor(11), 2);
  assert.equal(getMaxUnusedEscapesForFloor(15), 2);

  // Exact regression for One Piece Floor 4: Brook already spent, Perospero & Katakuri falsely padded
  const brookUsed: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'brook',
      canonicalName: 'Brook',
      rawInput: 'Brook',
      aliases: ['Soul King'],
    },
  ];

  const brookPruned = pruneAndValidateCandidateAnswers({
    prompt:
      'Nombra un personaje que pueda proyectar su propia alma o espíritu fuera de su cuerpo físico para reconocimiento o combate.',
    targetFloor: 4,
    proposedAnswers: [
      { canonicalId: 'brook', canonicalName: 'Brook', aliases: ['Soul King'] },
      {
        canonicalId: 'charlotte-perospero',
        canonicalName: 'Charlotte Perospero',
        aliases: ['Perospero'],
      },
      {
        canonicalId: 'charlotte-katakuri',
        canonicalName: 'Charlotte Katakuri',
        aliases: ['Katakuri'],
      },
    ],
    rawMostObviousAnswer: 'Brook',
    audit: {
      level: 4,
      isSolvable: false,
      isSingleCharacterSignatureTrap: true,
      isAmbiguous: false,
      auditSummary: 'Solo Brook posee proyección astral literal del alma.',
      candidateVerdicts: [
        {
          canonicalName: 'Brook',
          satisfiesLiterally: true,
          confidence: 0.98,
          canonReason: 'La Yomi Yomi no Mi le permite proyectar su alma.',
        },
        {
          canonicalName: 'Charlotte Perospero',
          satisfiesLiterally: false,
          confidence: 0.96,
          canonReason: 'Usa la Pero Pero no Mi de caramelo, no proyecta su alma.',
        },
        {
          canonicalName: 'Charlotte Katakuri',
          satisfiesLiterally: false,
          confidence: 0.96,
          canonReason: 'Usa la Mochi Mochi no Mi, no proyecta su alma.',
        },
      ],
    },
    usedAnswers: brookUsed,
  });

  assert.equal(brookPruned.ok, false);
  assert.equal(brookPruned.unusedEscapeCount, 0);

  // Even if auditor flags isSolvable: true and isSingleCharacterSignatureTrap: false,
  // pruning Perospero & Katakuri must STILL reject the question!
  const prunedAfterFalseStrip = pruneAndValidateCandidateAnswers({
    prompt:
      'Nombra un personaje que pueda proyectar su propia alma fuera de su cuerpo físico.',
    targetFloor: 4,
    proposedAnswers: [
      { canonicalId: 'brook', canonicalName: 'Brook', aliases: [] },
      {
        canonicalId: 'charlotte-perospero',
        canonicalName: 'Charlotte Perospero',
        aliases: [],
      },
      {
        canonicalId: 'charlotte-katakuri',
        canonicalName: 'Charlotte Katakuri',
        aliases: [],
      },
    ],
    rawMostObviousAnswer: 'Brook',
    audit: {
      level: 4,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      auditSummary: 'Solo Brook cumple literalmente.',
      candidateVerdicts: [
        {
          canonicalName: 'Brook',
          satisfiesLiterally: true,
          confidence: 0.98,
          canonReason: 'Proyecta su alma.',
        },
        {
          canonicalName: 'Charlotte Perospero',
          satisfiesLiterally: false,
          confidence: 0.95,
          canonReason: 'Fruta de caramelo, no alma.',
        },
        {
          canonicalName: 'Charlotte Katakuri',
          satisfiesLiterally: false,
          confidence: 0.95,
          canonReason: 'Fruta de mochi, no alma.',
        },
      ],
    },
    usedAnswers: brookUsed,
  });

  assert.equal(prunedAfterFalseStrip.ok, false);
  assert.deepEqual(prunedAfterFalseStrip.prunedNames, [
    'Charlotte Perospero',
    'Charlotte Katakuri',
  ]);
  assert.equal(prunedAfterFalseStrip.verifiedAnswers.length, 1);
  assert.equal(prunedAfterFalseStrip.unusedEscapeCount, 0);

  // Floor 4 requires >= 3 verified unused escapes: 2 unused must be rejected, 3 unused accepted
  const twoEscapesOnly = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un miembro de la Peor Generación.',
    targetFloor: 4,
    proposedAnswers: [
      { canonicalId: 'monkey-d-luffy', canonicalName: 'Monkey D. Luffy', aliases: ['Luffy'] },
      { canonicalId: 'roronoa-zoro', canonicalName: 'Roronoa Zoro', aliases: ['Zoro'] },
      { canonicalId: 'trafalgar-law', canonicalName: 'Trafalgar Law', aliases: ['Law'] },
    ],
    rawMostObviousAnswer: 'Monkey D. Luffy',
    audit: {
      level: 4,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      auditSummary: 'Válida.',
      candidateVerdicts: [
        { canonicalName: 'Monkey D. Luffy', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Roronoa Zoro', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Trafalgar Law', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
      ],
    },
    usedAnswers: [
      {
        level: 1,
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        rawInput: 'Luffy',
        aliases: ['Luffy'],
      },
    ],
  });
  assert.equal(twoEscapesOnly.ok, false);
  assert.equal(twoEscapesOnly.unusedEscapeCount, 2);

  const threeEscapesValid = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un miembro de la Peor Generación.',
    targetFloor: 4,
    proposedAnswers: [
      { canonicalId: 'monkey-d-luffy', canonicalName: 'Monkey D. Luffy', aliases: ['Luffy'] },
      { canonicalId: 'roronoa-zoro', canonicalName: 'Roronoa Zoro', aliases: ['Zoro'] },
      { canonicalId: 'trafalgar-law', canonicalName: 'Trafalgar Law', aliases: ['Law'] },
      { canonicalId: 'eustass-kid', canonicalName: 'Eustass Kid', aliases: ['Kid'] },
      { canonicalId: 'charlotte-perospero', canonicalName: 'Charlotte Perospero', aliases: [] },
    ],
    rawMostObviousAnswer: 'Monkey D. Luffy',
    audit: {
      level: 4,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      auditSummary: 'Perospero podado; 4 miembros reales.',
      candidateVerdicts: [
        { canonicalName: 'Monkey D. Luffy', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Roronoa Zoro', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Trafalgar Law', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Eustass Kid', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Supernova.' },
        { canonicalName: 'Charlotte Perospero', satisfiesLiterally: false, confidence: 0.98, canonReason: 'No es de la Peor Generación.' },
      ],
    },
    usedAnswers: [
      {
        level: 1,
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        rawInput: 'Luffy',
        aliases: ['Luffy'],
      },
    ],
  });
  assert.equal(threeEscapesValid.ok, true);
  assert.equal(threeEscapesValid.unusedEscapeCount, 3);
  assert.deepEqual(threeEscapesValid.prunedNames, ['Charlotte Perospero']);
  assert.ok(
    !threeEscapesValid.verifiedAnswers.some(
      (a) => a.canonicalId === 'charlotte-perospero'
    )
  );
});

test('Black Clover Floor 4 guarantees >= 3 unused escapes and template fallbacks never leak unrelated characters', () => {
  const { seedQuestions } = buildInfiniteSeedQuestions('black-clover');
  const usedAnswers: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'asta',
      canonicalName: 'Asta',
      rawInput: 'Asta',
      aliases: [],
    },
    {
      level: 2,
      canonicalId: 'yuno',
      canonicalName: 'Yuno',
      rawInput: 'Yuno',
      aliases: ['Yuno Grinberryall'],
    },
    {
      level: 3,
      canonicalId: 'yami-sukehiro',
      canonicalName: 'Yami Sukehiro',
      rawInput: 'Yami',
      aliases: ['Yami'],
    },
  ];

  const q4 = buildInfiniteLocalFallbackQuestion({
    topicId: 'black-clover',
    targetLevel: 4,
    usedAnswers,
    askedPrompts: seedQuestions.slice(0, 3).map((q) => q.prompt),
  });

  assert.equal(q4.level, 4);
  assert.ok(
    countUnusedEscapes(q4.knownAnswers, usedAnswers) >= 3,
    `Black Clover Floor 4 must provide at least 3 unused escapes, got ${countUnusedEscapes(q4.knownAnswers, usedAnswers)} for "${q4.prompt}"`
  );

  // Exhaust curated pool to force template fallback -> verify zero unrelated characters leaked
  const allDbPrompts = getThematicQuestionPool('black-clover').map((q) => q.prompt);
  const templateFallback = selectThematicDatabaseQuestion({
    topicId: 'black-clover',
    targetFloor: 20,
    databasePool: getThematicQuestionPool('black-clover'),
    usedAnswers,
    askedPrompts: allDbPrompts,
  });

  assert.equal(templateFallback.knownAnswers.length, 0);
  assert.deepEqual(templateFallback.obviousAnswers, []);
  assert.equal(templateFallback.mostObviousAnswer, '');

  const summary = buildGameSummary({
    gameMode: 'infinite',
    topicId: 'black-clover',
    topicName: 'Black Clover',
    topicMode: 'franchise',
    questions: [templateFallback],
    usedAnswers,
    outcomes: [
      {
        level: 20,
        prompt: templateFallback.prompt,
        difficulty: templateFallback.difficulty,
        status: 'failed',
        timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
        timeRemainingSeconds: 0,
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        attempts: 1,
      },
    ],
  });

  assert.equal(summary.outcomes[0].mostObviousAnswer, undefined);
  assert.deepEqual(summary.outcomes[0].alternativeAnswers, []);
});

test('Infinite Mode seed questions rotate on retry instead of repeating the same 6 opening floors', () => {
  for (const topicId of ['one-piece', 'dragon-ball', 'black-clover', 'naruto', 'shonen']) {
    const firstRun = buildInfiniteSeedQuestions(topicId, []);
    assert.equal(firstRun.seedQuestions.length, 6);
    const firstPrompts = firstRun.seedQuestions.map((q) => q.prompt);

    const retryRun = buildInfiniteSeedQuestions(topicId, firstPrompts);
    assert.equal(retryRun.seedQuestions.length, 6);
    const retryPrompts = retryRun.seedQuestions.map((q) => q.prompt);

    const firstSet = new Set(firstPrompts.map(normalizeAnswerText));
    const freshCount = retryPrompts.filter(
      (p) => !firstSet.has(normalizeAnswerText(p))
    ).length;
    assert.ok(
      freshCount >= 4,
      `Retry on "${topicId}" should rotate opening floors (only ${freshCount}/6 fresh)`
    );
  }
});

test('Numbered entities (Androide 18 vs 17, Gamma 1 vs 2) never cross-match and spaced/unspaced names (Ten Shin Han vs Tenshinhan) always collide as duplicates', () => {
  const androidQuestion: TowerQuestion = {
    id: 'db-androids-test',
    level: 5,
    topicId: 'dragon-ball',
    topicName: 'Dragon Ball',
    difficulty: 'Difícil',
    prompt: 'Nombra un androide o bioandroide creado por el Dr. Gero.',
    mostObviousAnswer: 'Androide 17',
    mostObviousCanonicalId: 'androide-17',
    obviousAnswers: ['Androide 17', 'Androide 18'],
    knownAnswers: [
      {
        canonicalId: 'androide-17',
        canonicalName: 'Androide 17',
        aliases: ['Lapis', 'Numero 17', 'C-17', '17'],
      },
      {
        canonicalId: 'androide-18',
        canonicalName: 'Androide 18',
        aliases: ['Lazuli', 'Numero 18', 'C-18', '18'],
      },
      {
        canonicalId: 'androide-16',
        canonicalName: 'Androide 16',
        aliases: ['Numero 16', 'C-16'],
      },
      {
        canonicalId: 'androide-19',
        canonicalName: 'Androide 19',
        aliases: ['Numero 19'],
      },
      {
        canonicalId: 'androide-20',
        canonicalName: 'Androide 20',
        aliases: ['Dr. Gero', 'Doctor Gero'],
      },
      {
        canonicalId: 'gamma-1',
        canonicalName: 'Gamma 1',
        aliases: [],
      },
      {
        canonicalId: 'gamma-2',
        canonicalName: 'Gamma 2',
        aliases: [],
      },
    ],
    referenceNotes: 'Androides de Dragon Ball.',
  };

  // Typing "androide 18" MUST resolve to "Androide 18", never "Androide 17"
  const a18 = validateAnswerLocally('androide 18', androidQuestion, []);
  assert.ok(a18);
  assert.equal(a18.isValid, true);
  assert.equal(a18.canonicalAnswer, 'Androide 18');

  // Typo with matching number ("android 18") must resolve to "Androide 18"
  const a18Typo = validateAnswerLocally('android 18', androidQuestion, []);
  assert.ok(a18Typo);
  assert.equal(a18Typo.isValid, true);
  assert.equal(a18Typo.canonicalAnswer, 'Androide 18');

  // Every other numbered android resolves to its exact number even though Androide 17 is first
  for (const [input, expected] of [
    ['Androide 16', 'Androide 16'],
    ['androide 19', 'Androide 19'],
    ['Androide 20', 'Androide 20'],
    ['C-18', 'Androide 18'],
    ['Gamma 2', 'Gamma 2'],
  ] as const) {
    const res = validateAnswerLocally(input, androidQuestion, []);
    assert.ok(res, `Expected match for "${input}"`);
    assert.equal(res.isValid, true);
    assert.equal(res.canonicalAnswer, expected);
  }

  // Having used "Androide 17" earlier MUST NOT block "Androide 18", "Androide 16", or "Androide18"
  const usedA17: UsedAnswerRecord[] = [
    {
      level: 2,
      canonicalId: 'androide-17',
      canonicalName: 'Androide 17',
      rawInput: 'Androide 17',
      aliases: ['Numero 17', '17'],
    },
  ];
  const a18AfterA17 = validateAnswerLocally('Androide 18', androidQuestion, usedA17);
  assert.ok(a18AfterA17);
  assert.equal(a18AfterA17.isValid, true);
  assert.equal(a18AfterA17.alreadyUsed, false);
  assert.equal(a18AfterA17.canonicalAnswer, 'Androide 18');

  assert.equal(findUsedCollision('Androide 18', usedA17), null);
  assert.equal(findUsedCollision('Androide18', usedA17), null);
  assert.equal(findUsedCollision('Androide 16', usedA17), null);
  // While reusing "Androide 17" / "Android 17" / "Numero 17" IS blocked
  assert.ok(findUsedCollision('Androide 17', usedA17));
  assert.ok(findUsedCollision('Android 17', usedA17));
  assert.ok(findUsedCollision('Numero 17', usedA17));

  // Spaced vs unspaced compound name equivalence: "Ten Shin Han" === "Tenshinhan" === "Ten Shinhan" === "Tien Shinhan"
  const usedTenShinHan: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'ten-shin-han',
      canonicalName: 'Ten Shin Han',
      rawInput: 'Ten Shin Han',
      aliases: [], // Even with empty aliases (e.g. Gemini-accepted Floor 1)
    },
  ];

  for (const variant of ['Tenshinhan', 'tenshinhan', 'Ten Shinhan', 'Ten Shin Han', 'Tien Shinhan']) {
    const col = findUsedCollision(variant, usedTenShinHan);
    assert.ok(col, `Expected duplicate collision for "${variant}" after "Ten Shin Han"`);
    assert.equal(col.canonicalName, 'Ten Shin Han');
  }

  // Reverse direction: Floor 1 stored "Tenshinhan" (canonicalId: "tenshinhan"), Floor 4 has "Ten Shin Han"
  const usedTenshinhan: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'tenshinhan',
      canonicalName: 'Tenshinhan',
      rawInput: 'Tenshinhan',
      aliases: [],
    },
  ];

  const tienQuestion: TowerQuestion = {
    id: 'db-tien-test',
    level: 4,
    topicId: 'dragon-ball',
    topicName: 'Dragon Ball',
    difficulty: 'Intermedio',
    prompt: 'Nombra un ganador oficial del Torneo de las Artes Marciales.',
    mostObviousAnswer: 'Ten Shin Han',
    mostObviousCanonicalId: 'ten-shin-han',
    obviousAnswers: ['Ten Shin Han'],
    knownAnswers: [
      {
        canonicalId: 'ten-shin-han',
        canonicalName: 'Ten Shin Han',
        aliases: ['Tenshinhan', 'Tien'],
      },
    ],
    referenceNotes: 'Tenkaichi Budokai.',
  };

  for (const variant of ['Ten Shin Han', 'Tenshinhan', 'Tien']) {
    const dup = validateAnswerLocally(variant, tienQuestion, usedTenshinhan);
    assert.ok(dup, `Expected duplicate detection for "${variant}"`);
    assert.equal(dup.isValid, false);
    assert.equal(dup.alreadyUsed, true);
  }
});

test('Modo Versus Local sanitizes team names, tallies local series wins, alternates starter on rematch, and resets scoreboard cleanly', () => {
  assert.equal(sanitizeTeamName('   ', 'Equipo Rojo'), 'Equipo Rojo');
  assert.equal(
    sanitizeTeamName('  Los   Akatsuki  ', 'Equipo Rojo'),
    'Los Akatsuki'
  );
  assert.equal(
    sanitizeTeamName('NombreDemasiadoLargoParaElMarcador', 'Equipo Azul')
      .length,
    18
  );

  // Initial starter honors preference, rematch alternates regardless of preference
  assert.equal(resolveStartingTeam('red', undefined, false), 'red');
  assert.equal(resolveStartingTeam('blue', undefined, false), 'blue');
  assert.equal(resolveStartingTeam('red', 'red', true), 'blue');
  assert.equal(resolveStartingTeam('blue', 'blue', true), 'red');
  assert.equal(resolveStartingTeam('random', 'red', true), 'blue');

  // Win tracking increments exact team and matchesPlayed while preserving names
  const custom = {
    ...DEFAULT_VERSUS_SESSION,
    redName: 'Akatsuki',
    blueName: 'Konoha',
  };
  const afterRedWin = applyVersusWin(custom, 'red', 'red');
  assert.equal(afterRedWin.redWins, 1);
  assert.equal(afterRedWin.blueWins, 0);
  assert.equal(afterRedWin.matchesPlayed, 1);
  assert.equal(afterRedWin.lastStarter, 'red');

  const afterBlueWin = applyVersusWin(afterRedWin, 'blue', 'blue');
  assert.equal(afterBlueWin.redWins, 1);
  assert.equal(afterBlueWin.blueWins, 1);
  assert.equal(afterBlueWin.matchesPlayed, 2);
  assert.equal(afterBlueWin.lastStarter, 'blue');

  // Resetting scoreboard zeroes counters while preserving edited team names
  const reset = resetVersusScoreboard(afterBlueWin);
  assert.equal(reset.redWins, 0);
  assert.equal(reset.blueWins, 0);
  assert.equal(reset.matchesPlayed, 0);
  assert.equal(reset.lastStarter, undefined);
  assert.equal(reset.redName, 'Akatsuki');
  assert.equal(reset.blueName, 'Konoha');
});

test("JoJo's Bizarre Adventure franchise has 7 curated levels, bait-to-trap chains, deep thematic pool, and strictly excludes Parts 8-9 and unaired late Steel Ball Run spoilers", () => {
  const jojoSearch = searchTopics(FRANCHISE_TOPICS, 'jojo');
  assert.equal(jojoSearch.length, 1);
  assert.equal(jojoSearch[0].id, 'jojos-bizarre-adventure');

  const sbrSearch = searchTopics(FRANCHISE_TOPICS, 'steel ball run');
  assert.equal(sbrSearch.length, 1);
  assert.equal(sbrSearch[0].id, 'jojos-bizarre-adventure');

  const tower = buildLocalTowerQuestions('jojos-bizarre-adventure');
  assert.equal(tower.length, 7);

  // Verify bait-to-trap chains (L1 Jotaro -> L5 Time-stop; L2 DIO -> L6 Stone Mask; L3 Joseph -> L7 Hamon)
  const earlyIds = new Set(
    tower.filter((q) => q.level <= 3).map((q) => q.mostObviousCanonicalId)
  );
  const traps = tower
    .filter((q) => q.level >= 5)
    .filter((q) => earlyIds.has(q.mostObviousCanonicalId));
  assert.ok(traps.length >= 2);

  // Deep thematic pool spans Parts 1-6 + aired SBR Stages 1-3
  const pool = getThematicQuestionPool('jojos-bizarre-adventure');
  assert.ok(
    pool.length >= 15,
    `Expected >= 15 total curated+deep JoJo questions, got ${pool.length}`
  );

  // Strictly block Parts 8-9 and unaired late-Part-7 spoilers across prompts, notes, and answers
  const forbiddenPattern =
    /\b(jojolion|jojolands|the jojolands|parte 8|parte 9|part 8|part 9|josuke higashikata 8|jodio|love train|tusk act 4|ball breaker|d4c|dirty deeds done dirt cheap|ringo roadagain|funny valentine)\b/i;

  for (const q of [...tower, ...pool]) {
    const combinedText = [
      q.prompt,
      q.referenceNotes,
      q.mostObviousAnswer,
      ...q.knownAnswers.flatMap((a) => [a.canonicalName, ...a.aliases]),
    ].join(' | ');
    assert.equal(
      forbiddenPattern.test(combinedText),
      false,
      `JoJo question "${q.id}" violated anime-only canon boundary: "${q.prompt}"`
    );
  }
});

test('Modo Supervivencia manages 2-4 players, customizable lives, turn handoff after life loss, elimination podium order, and zero-repeat roulette pool', () => {
  const players = createSurvivalPlayers({
    ...DEFAULT_SURVIVAL_CONFIG,
    playerCount: 3,
    playerNames: ['Jotaro', 'Joseph', 'Gyro', 'Johnny'],
    initialLives: 2,
    orderMode: 'ordered',
  });

  assert.equal(players.length, 3);
  assert.deepEqual(
    players.map((p) => p.name),
    ['Jotaro', 'Joseph', 'Gyro']
  );
  assert.ok(players.every((p) => p.lives === 2 && !p.eliminated));

  // Turn 1: Joseph (idx 1) loses 1 life -> still alive (1 life), next active MUST be Gyro (idx 2)
  const loss1 = applySurvivalLifeLoss(players, 1);
  assert.equal(loss1.fallenPlayer.name, 'Joseph');
  assert.equal(loss1.fallenPlayer.lives, 1);
  assert.equal(loss1.wasEliminated, false);
  assert.equal(loss1.winner, null);
  assert.equal(loss1.nextActiveIndex, 2);

  // Turn 2: Joseph (idx 1) loses 2nd life -> ELIMINATED (order 1), next active MUST be Gyro (idx 2)
  const loss2 = applySurvivalLifeLoss(loss1.players, 1);
  assert.equal(loss2.fallenPlayer.name, 'Joseph');
  assert.equal(loss2.fallenPlayer.lives, 0);
  assert.equal(loss2.wasEliminated, true);
  assert.equal(loss2.fallenPlayer.eliminatedAtOrder, 1);
  assert.equal(loss2.livingCount, 2);
  assert.equal(loss2.winner, null);
  assert.equal(loss2.nextActiveIndex, 2);

  // Next living player strictly after Jotaro (idx 0) MUST skip eliminated Joseph (idx 1) -> Gyro (idx 2)
  assert.equal(getNextLivingPlayerIndex(loss2.players, 0), 2);
  // Next living player strictly after Gyro (idx 2) wraps around to Jotaro (idx 0)
  assert.equal(getNextLivingPlayerIndex(loss2.players, 2), 0);

  // Gyro (idx 2) loses 2 lives -> ELIMINATED (order 2) -> Jotaro (idx 0) is sole survivor WINNER
  const loss3 = applySurvivalLifeLoss(loss2.players, 2);
  assert.equal(loss3.winner, null);
  const loss4 = applySurvivalLifeLoss(loss3.players, 2);
  assert.equal(loss4.wasEliminated, true);
  assert.equal(loss4.livingCount, 1);
  assert.ok(loss4.winner);
  assert.equal(loss4.winner.name, 'Jotaro');

  // Podium order: 1st Jotaro (winner), 2nd Gyro (last eliminated), 3rd Joseph (first eliminated)
  const podium = buildSurvivalPodium(loss4.players);
  assert.deepEqual(
    podium.map((p) => p.name),
    ['Jotaro', 'Gyro', 'Joseph']
  );

  // Zero-repeat roulette pool excludes exhausted towers
  const initialPool = getAvailableSurvivalTopics('all', []);
  assert.equal(initialPool.topics.length, ALL_TOPICS.length);
  assert.equal(initialPool.poolRecycled, false);

  const afterTwoTowers = getAvailableSurvivalTopics('all', [
    'naruto',
    'jojos-bizarre-adventure',
  ]);
  assert.equal(afterTwoTowers.topics.length, ALL_TOPICS.length - 2);
  assert.equal(
    afterTwoTowers.topics.some(
      (t) => t.id === 'naruto' || t.id === 'jojos-bizarre-adventure'
    ),
    false
  );

  // Marathon recycle fallback unlocks pool except the immediate last played tower
  const allIds = ALL_TOPICS.map((t) => t.id);
  const recycled = getAvailableSurvivalTopics('all', allIds, 'one-piece');
  assert.equal(recycled.poolRecycled, true);
  assert.equal(recycled.topics.length, ALL_TOPICS.length - 1);
  assert.equal(
    recycled.topics.some((t) => t.id === 'one-piece'),
    false
  );
});

test('Critic & Engineer audit: all 36 topics pass sibling-safe matching, exact duplicate blocking, and multi-run playthrough simulation (Classic + Infinite)', () => {
  // 1. Sibling & lookalike names must NEVER falsely block each other
  const distinctPairs: Array<[string, string]> = [
    ['Naruto Uzumaki', 'Boruto Uzumaki'],
    ['Son Gohan', 'Son Goten'],
    ['Maki Zenin', 'Mai Zenin'],
    ['Tanjiro Kamado', 'Tanjuro Kamado'],
    ['DIO', 'Diego Brando'],
    ['Yandere', 'Dandere'],
    ['Dr. Genus', 'Genos'],
    ['Rey Vegeta', 'Vegeta'],
    ['Respiración del Agua', 'Respiración de la Luna'],
    ['Respiración del Amor', 'Respiración de la Flor'],
  ];

  for (const [first, second] of distinctPairs) {
    const used: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: normalizeAnswerText(first).replace(/\s+/g, '-'),
        canonicalName: first,
        rawInput: first,
        aliases: [],
      },
    ];
    const secondId = normalizeAnswerText(second).replace(/\s+/g, '-');
    assert.equal(
      findUsedCollision(second, used, secondId, second, []),
      null,
      `Distinct answer "${second}" must not be falsely blocked after "${first}"`
    );
  }

  // 2. Lookalike short names must never cross-match ("Hanami" != "Nanami")
  const jjkTower = buildLocalTowerQuestions('jujutsu-kaisen');
  const jjkL5 = jjkTower[4];
  const usedHanami: UsedAnswerRecord[] = [
    {
      level: 3,
      canonicalId: 'hanami',
      canonicalName: 'Hanami',
      rawInput: 'Hanami',
      aliases: [],
    },
  ];
  const hanamiOnL5 = validateAnswerLocally('Hanami', jjkL5, usedHanami);
  assert.ok(hanamiOnL5);
  assert.equal(hanamiOnL5.isValid, false);
  assert.equal(hanamiOnL5.alreadyUsed, true);

  // 3. Exact already-used name ("Captain Tsubasa") must stay blocked even if a later level lists "Captain Tsubasa J"
  const deportesTower = buildLocalTowerQuestions('deportes');
  const deportesL7 = deportesTower[6];
  const usedTsubasa: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'captain-tsubasa',
      canonicalName: 'Captain Tsubasa',
      rawInput: 'Captain Tsubasa',
      aliases: ['Supercampeones'],
    },
  ];
  const tsubasaOnL7 = validateAnswerLocally('Captain Tsubasa', deportesL7, usedTsubasa);
  assert.ok(tsubasaOnL7);
  assert.equal(tsubasaOnL7.isValid, false);
  assert.equal(tsubasaOnL7.alreadyUsed, true);

  // 4. Exhaustive catalog integrity + multi-run simulation across ALL 36 topics
  const errors: string[] = [];

  for (const topic of ALL_TOPICS) {
    const pool = getThematicQuestionPool(topic.id);

    // Every canonical answer & alias in every question must self-validate cleanly and never falsely block a sibling answer
    for (const q of pool) {
      for (const ans of q.knownAnswers) {
        const selfRes = validateAnswerLocally(ans.canonicalName, q, []);
        if (!selfRes || !selfRes.isValid || selfRes.canonicalId !== ans.canonicalId) {
          errors.push(`[SELF_FAIL] ${topic.id} ${q.id}: "${ans.canonicalName}"`);
        }

        for (const alias of ans.aliases) {
          const aliasRes = validateAnswerLocally(alias, q, []);
          if (!aliasRes || !aliasRes.isValid) {
            errors.push(`[ALIAS_FAIL] ${topic.id} ${q.id}: "${alias}"`);
          }
        }

        const usedSingle: UsedAnswerRecord[] = [
          {
            level: q.level,
            canonicalId: ans.canonicalId,
            canonicalName: ans.canonicalName,
            rawInput: ans.canonicalName,
            aliases: ans.aliases,
          },
        ];

        // Re-entering the same answer must ALWAYS be blocked
        const dupRes = validateAnswerLocally(ans.canonicalName, q, usedSingle);
        if (!dupRes || dupRes.isValid || !dupRes.alreadyUsed) {
          errors.push(`[DUP_MISSED] ${topic.id} ${q.id}: "${ans.canonicalName}"`);
        }

        // Every OTHER canonical answer in the same question must stay valid
        for (const other of q.knownAnswers) {
          if (other.canonicalId === ans.canonicalId) continue;
          const otherRes = validateAnswerLocally(other.canonicalName, q, usedSingle);
          if (!otherRes || !otherRes.isValid) {
            errors.push(
              `[FALSE_DUP] ${topic.id} ${q.id}: "${ans.canonicalName}" blocked "${other.canonicalName}"`
            );
          }
        }
      }
    }

    // Simulate 3 Classic L1-L7 playthroughs (always picking unused valid answers, including bait-first strategy)
    for (let run = 0; run < 3; run += 1) {
      const tower = buildLocalTowerQuestions(topic.id);
      const used: UsedAnswerRecord[] = [];
      for (const q of tower) {
        const validChoices = q.knownAnswers.filter(
          (a) =>
            !findUsedCollision(
              a.canonicalName,
              used,
              a.canonicalId,
              a.canonicalName,
              a.aliases
            )
        );
        if (validChoices.length === 0) {
          errors.push(`[CLASSIC_DEADEND] ${topic.id} run ${run} L${q.level}: "${q.prompt}"`);
          break;
        }
        const pick = validChoices[run % validChoices.length];
        const res = validateAnswerLocally(pick.canonicalName, q, used);
        if (!res || !res.isValid) {
          errors.push(
            `[CLASSIC_REJECT] ${topic.id} run ${run} L${q.level}: "${pick.canonicalName}"`
          );
          break;
        }
        used.push({
          level: q.level,
          canonicalId: pick.canonicalId,
          canonicalName: pick.canonicalName,
          rawInput: pick.canonicalName,
          aliases: pick.aliases,
        });
      }
    }

    // Simulate 3 Infinite L1-L10 playthroughs per topic (108 infinite runs + 108 classic runs = 216 full runs)
    for (let run = 0; run < 3; run += 1) {
      const { seedQuestions } = buildInfiniteSeedQuestions(topic.id);
      const used: UsedAnswerRecord[] = [];
      const askedPrompts: string[] = [];

      for (let floor = 1; floor <= 12; floor += 1) {
        const q =
          floor <= seedQuestions.length
            ? seedQuestions[floor - 1]
            : floor === LOCAL_BANK_MAX_FLOOR
              ? selectPredictiveFloor7Question({
                  topicId: topic.id,
                  usedAnswers: used,
                  askedPrompts,
                })
              : buildInfiniteLocalFallbackQuestion({
                  topicId: topic.id,
                  targetLevel: floor,
                  usedAnswers: used,
                  askedPrompts,
                });
        askedPrompts.push(q.prompt);

        // Verify previously sealed answers are ALWAYS blocked on subsequent floors
        for (const prev of used) {
          const recheck = validateAnswerLocally(prev.canonicalName, q, used);
          if (recheck && recheck.isValid) {
            errors.push(
              `[INF_DUP_MISSED] ${topic.id} run ${run} F${floor}: "${prev.canonicalName}" accepted again`
            );
          }
        }

        if (q.knownAnswers.length === 0) continue;
        const validChoices = q.knownAnswers.filter(
          (a) =>
            !findUsedCollision(
              a.canonicalName,
              used,
              a.canonicalId,
              a.canonicalName,
              a.aliases
            )
        );
        if (validChoices.length === 0) {
          errors.push(`[INF_DEADEND] ${topic.id} run ${run} F${floor}: "${q.prompt}"`);
          break;
        }
        const pick = validChoices[(run + floor) % validChoices.length];
        const res = validateAnswerLocally(pick.canonicalName, q, used);
        if (!res || !res.isValid) {
          errors.push(
            `[INF_REJECT] ${topic.id} run ${run} F${floor}: "${pick.canonicalName}"`
          );
          break;
        }
        used.push({
          level: floor,
          canonicalId: pick.canonicalId,
          canonicalName: pick.canonicalName,
          rawInput: pick.canonicalName,
          aliases: pick.aliases,
        });
      }
    }
  }

  assert.equal(
    errors.length,
    0,
    `Critic audit found ${errors.length} issue(s):\n${errors.slice(0, 15).join('\n')}`
  );
});

test('30-second floor timer applies globally and all 36 topics have unique bespoke tower themes', () => {
  assert.equal(QUESTION_TIME_LIMIT_SECONDS, 30);
  assert.equal(calculateSpeedBonus(30), 60);
  assert.equal(calculateSpeedBonus(45), 60);
  assert.equal(calculateSpeedBonus(0), 0);

  const seenFinials = new Set<string>();
  const seenTitles = new Set<string>();

  for (const topic of ALL_TOPICS) {
    assert.ok(
      TOWER_THEMES[topic.id],
      `Missing bespoke TOWER_THEMES entry for topic "${topic.id}"`
    );
    const theme = getTowerTheme(topic.id);
    assert.strictEqual(theme, TOWER_THEMES[topic.id]);
    assert.ok(theme.towerTitle.trim().length >= 4, `Empty towerTitle for "${topic.id}"`);
    assert.equal(
      seenTitles.has(theme.towerTitle),
      false,
      `Duplicate towerTitle "${theme.towerTitle}" on "${topic.id}"`
    );
    seenTitles.add(theme.towerTitle);

    assert.equal(
      seenFinials.has(theme.finial),
      false,
      `Duplicate finial "${theme.finial}" on "${topic.id}"`
    );
    seenFinials.add(theme.finial);

    const frames = getFinialFrames(theme.finial);
    assert.equal(frames.length, 2, `Finial "${theme.finial}" must have 2 animation frames`);
    for (const frame of frames) {
      assert.equal(frame.length, 10, `Finial "${theme.finial}" frame must be 10 rows tall`);
      for (const row of frame) {
        assert.equal(row.length, 16, `Finial "${theme.finial}" row must be 16 cols wide`);
      }
    }
  }

  assert.equal(seenFinials.size, 36);
  assert.equal(seenTitles.size, 36);
});

function createMockSocket(): RoomSocketLike & { messages: ServerRoomMessage[] } {
  const messages: ServerRoomMessage[] = [];
  return {
    readyState: 1,
    messages,
    send(data: string) {
      messages.push(JSON.parse(data) as ServerRoomMessage);
    },
  };
}

test('Online RoomManager enforces host/turn auth, Versus gameplay, and Survival capacity', async () => {
  const manager = new RoomManager({ useAi: false, introDurationMs: 0 });
  try {
    const hostSocket = createMockSocket();
    const guestSocket = createMockSocket();
    const intruderSocket = createMockSocket();

    // 1. Create Versus room with manual Naruto topic
    const created = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'NarutoFan',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
      },
      hostSocket
    );
    assert.ok(created, 'Host should create a Versus room');
    assert.equal(created.code.length, 6);
    assert.equal(created.state.players.length, 1);
    assert.equal(created.state.players[0].isHost, true);

    // Public preview should exist and allow joining
    const preview = manager.getRoomPreview(created.code);
    assert.equal(preview.exists, true);
    assert.equal(preview.canJoin, true);
    assert.equal(preview.mode, 'versus');
    assert.equal(preview.playerCount, 1);
    assert.equal(preview.maxPlayers, 2);

    // Host cannot start with only 1 player
    assert.equal(
      manager.startMatch(
        {
          code: created.code,
          playerId: created.playerId,
          playerToken: created.playerToken,
        },
        hostSocket
      ),
      false
    );

    // 2. Guest joins Versus room
    const joined = manager.joinRoom(
      { code: created.code, playerName: 'SasukeFan' },
      guestSocket
    );
    assert.ok(joined, 'Second player should join Versus room');
    assert.equal(joined.state.players.length, 2);
    assert.equal(manager.getRoomPreview(created.code).canJoin, false);

    // Third player is blocked because Versus max is 2
    assert.equal(
      manager.joinRoom(
        { code: created.code, playerName: 'ExtraPlayer' },
        intruderSocket
      ),
      null
    );

    // Unauthorized token cannot rejoin or start
    assert.equal(
      manager.rejoinRoom(
        {
          code: created.code,
          playerId: created.playerId,
          playerToken: 'invalid-token-0000',
        },
        intruderSocket
      ),
      false
    );

    // Non-host guest cannot start match or modify settings
    assert.equal(
      manager.startMatch(
        {
          code: created.code,
          playerId: joined.playerId,
          playerToken: joined.playerToken,
        },
        guestSocket
      ),
      false
    );
    assert.equal(
      manager.updateSettings(
        {
          code: created.code,
          playerId: joined.playerId,
          playerToken: joined.playerToken,
          selectedTopicId: 'one-piece',
        },
        guestSocket
      ),
      false
    );

    // 3. Host starts Versus manual match
    assert.equal(
      manager.startMatch(
        {
          code: created.code,
          playerId: created.playerId,
          playerToken: created.playerToken,
        },
        hostSocket
      ),
      true
    );

    // Inspect latest state broadcast and verify no spoilers/tokens leak
    const lastStateMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(lastStateMsg && lastStateMsg.type === 'room:state');
    assert.equal(lastStateMsg.state.phase, 'playing');
    assert.equal(lastStateMsg.state.currentTopicId, 'naruto');
    assert.ok(lastStateMsg.state.currentQuestion);
    const serialized = JSON.stringify(lastStateMsg.state);
    assert.equal(serialized.includes('knownAnswers'), false);
    assert.equal(serialized.includes(created.playerToken), false);
    assert.equal(serialized.includes(joined.playerToken), false);

    // Non-active player cannot submit answer
    const activeId = lastStateMsg.state.activePlayerId;
    const activeCreds =
      activeId === created.playerId
        ? { id: created.playerId, token: created.playerToken, sock: hostSocket }
        : { id: joined.playerId, token: joined.playerToken, sock: guestSocket };
    const idleCreds =
      activeId === created.playerId
        ? { id: joined.playerId, token: joined.playerToken, sock: guestSocket }
        : { id: created.playerId, token: created.playerToken, sock: hostSocket };

    const idleSubmit = await manager.submitAnswer(
      {
        code: created.code,
        playerId: idleCreds.id,
        playerToken: idleCreds.token,
        answer: 'Naruto Uzumaki',
      },
      idleCreds.sock
    );
    assert.equal(idleSubmit, false);

    // Active player forfeits -> match finishes cleanly & updates winner score
    assert.equal(
      manager.forfeitTurn(
        {
          code: created.code,
          playerId: activeCreds.id,
          playerToken: activeCreds.token,
        },
        activeCreds.sock
      ),
      true
    );

    const finishedMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(finishedMsg && finishedMsg.type === 'room:state');
    assert.equal(finishedMsg.state.phase, 'finished');
    assert.equal(finishedMsg.state.seriesMatchesPlayed, 1);
    assert.equal(finishedMsg.state.result?.winnerPlayerId, idleCreds.id);

    // Host returns room to lobby cleanly
    assert.equal(
      manager.returnToLobby(
        {
          code: created.code,
          playerId: created.playerId,
          playerToken: created.playerToken,
        },
        hostSocket
      ),
      true
    );

    // 4. Survival room supports up to 4 players and rejects 5th
    const s1 = createMockSocket();
    const s2 = createMockSocket();
    const s3 = createMockSocket();
    const s4 = createMockSocket();
    const s5 = createMockSocket();

    const survivalRoom = manager.createRoom(
      { mode: 'survival', playerName: 'HostS', initialLives: 2 },
      s1
    );
    assert.ok(survivalRoom);
    assert.ok(manager.joinRoom({ code: survivalRoom.code, playerName: 'P2' }, s2));
    assert.ok(manager.joinRoom({ code: survivalRoom.code, playerName: 'P3' }, s3));
    const p4 = manager.joinRoom({ code: survivalRoom.code, playerName: 'P4' }, s4);
    assert.ok(p4);
    assert.equal(p4.state.players.length, 4);
    assert.equal(p4.state.initialLives, 2);
    assert.equal(
      manager.joinRoom({ code: survivalRoom.code, playerName: 'P5' }, s5),
      null
    );
  } finally {
    manager.dispose();
  }
});

test('Expanded bank depth, predictive Floor 7 (1–3 unused, non-general), and Floor 11+ (1–2 unused, non-general) hold across ALL 36 topics', () => {
  const issues: string[] = [];

  for (const topic of ALL_TOPICS) {
    const pool = getThematicQuestionPool(topic.id);
    const minPool = topic.mode === 'franchise' ? 20 : 15;
    if (pool.length < minPool) {
      issues.push(`[POOL_SIZE] ${topic.id}: has ${pool.length}, expected >= ${minPool}`);
    }

    // Verify closed-pool traps exist for Floor 7+ and Floor 11+
    const closedPoolTraps = pool.filter((q) => q.closedCanonicalPool === true);
    if (closedPoolTraps.length < 3) {
      issues.push(
        `[CLOSED_TRAPS] ${topic.id}: only ${closedPoolTraps.length} closedCanonicalPool questions`
      );
    }

    // Simulate Floors 1–6 using the local seed bank, picking the first valid answer each floor
    const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, []);
    if (seedQuestions.length !== 6) {
      issues.push(`[SEED_LEN] ${topic.id}: expected 6 seed floors, got ${seedQuestions.length}`);
      continue;
    }

    const used: UsedAnswerRecord[] = [];
    const askedPrompts: string[] = [];

    for (const q of seedQuestions) {
      askedPrompts.push(q.prompt);
      const choice = q.knownAnswers.find(
        (a) =>
          !findUsedCollision(
            a.canonicalName,
            used,
            a.canonicalId,
            a.canonicalName,
            a.aliases
          )
      );
      if (!choice) {
        issues.push(`[SEED_DEADEND] ${topic.id} F${q.level}: "${q.prompt}"`);
        break;
      }
      used.push({
        level: q.level,
        canonicalId: choice.canonicalId,
        canonicalName: choice.canonicalName,
        rawInput: choice.canonicalName,
        aliases: choice.aliases,
        questionPrompt: q.prompt,
      });
    }

    // Floor 7: predictive selection from local bank -> MUST be non-general & 1..3 unused answers
    const q7 = selectPredictiveFloor7Question({
      topicId: topic.id,
      usedAnswers: used,
      askedPrompts,
    });
    const f7Unused = countUnusedEscapes(q7.knownAnswers, used);
    if (isBroadOrGeneralPrompt(q7.prompt)) {
      issues.push(`[F7_BROAD] ${topic.id}: "${q7.prompt}"`);
    }
    if (f7Unused < 1 || f7Unused > 3) {
      issues.push(
        `[F7_CAP] ${topic.id}: expected 1..3 unused answers, got ${f7Unused} for "${q7.prompt}"`
      );
    }
    askedPrompts.push(q7.prompt);
    const q7Choice = q7.knownAnswers.find(
      (a) =>
        !findUsedCollision(
          a.canonicalName,
          used,
          a.canonicalId,
          a.canonicalName,
          a.aliases
        )
    );
    if (q7Choice) {
      used.push({
        level: 7,
        canonicalId: q7Choice.canonicalId,
        canonicalName: q7Choice.canonicalName,
        rawInput: q7Choice.canonicalName,
        aliases: q7Choice.aliases,
        questionPrompt: q7.prompt,
      });
    }

    // Simulate Floors 8–10 -> each must stay non-general and within 1..3 unused
    for (let floor = 8; floor <= 10; floor += 1) {
      const q = buildInfiniteLocalFallbackQuestion({
        topicId: topic.id,
        targetLevel: floor,
        usedAnswers: used,
        askedPrompts,
      });
      askedPrompts.push(q.prompt);
      const unusedCount = countUnusedEscapes(q.knownAnswers, used);
      if (isBroadOrGeneralPrompt(q.prompt)) {
        issues.push(`[F${floor}_BROAD] ${topic.id}: "${q.prompt}"`);
      }
      if (q.knownAnswers.length > 0 && (unusedCount < 1 || unusedCount > 3)) {
        issues.push(
          `[F${floor}_CAP] ${topic.id}: expected 1..3 unused, got ${unusedCount} for "${q.prompt}"`
        );
      }
      const pick = q.knownAnswers.find(
        (a) =>
          !findUsedCollision(
            a.canonicalName,
            used,
            a.canonicalId,
            a.canonicalName,
            a.aliases
          )
      );
      if (pick) {
        used.push({
          level: floor,
          canonicalId: pick.canonicalId,
          canonicalName: pick.canonicalName,
          rawInput: pick.canonicalName,
          aliases: pick.aliases,
          questionPrompt: q.prompt,
        });
      }
    }

    // Floor 11: MUST be non-general and strictly 1..2 unused answers maximum
    const q11 = buildInfiniteLocalFallbackQuestion({
      topicId: topic.id,
      targetLevel: 11,
      usedAnswers: used,
      askedPrompts,
    });
    const f11Unused = countUnusedEscapes(q11.knownAnswers, used);
    if (isBroadOrGeneralPrompt(q11.prompt)) {
      issues.push(`[F11_BROAD] ${topic.id}: "${q11.prompt}"`);
    }
    if (f11Unused < 1 || f11Unused > 2) {
      issues.push(
        `[F11_CAP] ${topic.id}: expected 1..2 unused answers, got ${f11Unused} for "${q11.prompt}"`
      );
    }
  }

  assert.equal(
    issues.length,
    0,
    `Strict Floor 7 / Floor 11 audit failed with ${issues.length} issue(s):\n${issues.slice(0, 20).join('\n')}`
  );
});

test('AI factual audit strictly blocks broad prompts and enforces max 3 unused on Floors 7–10 and max 2 unused on Floors 11+', () => {
  assert.equal(isBroadOrGeneralPrompt('Nombra un personaje de Naruto.'), true);
  assert.equal(isBroadOrGeneralPrompt('Nombra un anime de shonen famoso.'), true);
  assert.equal(
    isBroadOrGeneralPrompt(
      'Nombra a uno de los dos hermanos que despertaron el Mangekyō Sharingan Eterno en la historia de Naruto.'
    ),
    false
  );

  const usedOne: UsedAnswerRecord[] = [
    {
      level: 1,
      canonicalId: 'sasuke-uchiha',
      canonicalName: 'Sasuke Uchiha',
      rawInput: 'Sasuke',
      aliases: ['Sasuke'],
    },
  ];

  // Floor 8: broad prompt must be rejected even if auditor only checks 2 candidates
  const broadRejected = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un personaje de Naruto.',
    targetFloor: 8,
    proposedAnswers: [
      { canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', aliases: ['Sasuke'] },
      { canonicalId: 'madara-uchiha', canonicalName: 'Madara Uchiha', aliases: ['Madara'] },
    ],
    rawMostObviousAnswer: 'Sasuke Uchiha',
    audit: {
      level: 8,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: true,
      totalCanonicalMatchesInCanon: 100,
      auditSummary: 'Demasiado general.',
      candidateVerdicts: [
        { canonicalName: 'Sasuke Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Personaje.' },
        { canonicalName: 'Madara Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Personaje.' },
      ],
    },
    usedAnswers: usedOne,
  });
  assert.equal(broadRejected.ok, false);

  // Floor 8: > 3 unused escapes via totalCanonicalMatchesInCanon must be rejected
  const tooManyInCanonFloor8 = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un ninja del clan Uchiha que haya despertado el Mangekyō Sharingan.',
    targetFloor: 8,
    proposedAnswers: [
      { canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', aliases: ['Sasuke'] },
      { canonicalId: 'itachi-uchiha', canonicalName: 'Itachi Uchiha', aliases: ['Itachi'] },
      { canonicalId: 'madara-uchiha', canonicalName: 'Madara Uchiha', aliases: ['Madara'] },
    ],
    rawMostObviousAnswer: 'Sasuke Uchiha',
    audit: {
      level: 8,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: false,
      totalCanonicalMatchesInCanon: 6, // 6 - 1 used = 5 > 3!
      auditSummary: 'Existen 6 en el canon.',
      candidateVerdicts: [
        { canonicalName: 'Sasuke Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Uchiha con MS.' },
        { canonicalName: 'Itachi Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Uchiha con MS.' },
        { canonicalName: 'Madara Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Uchiha con MS.' },
      ],
    },
    usedAnswers: usedOne,
  });
  assert.equal(tooManyInCanonFloor8.ok, false);

  // Floor 11: 3 unused answers must be REJECTED (max is strictly 2)
  const threeOnFloor11 = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un miembro del trío original de los Sannin Legendarios de Konoha.',
    targetFloor: 11,
    proposedAnswers: [
      { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: [] },
      { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: [] },
      { canonicalId: 'orochimaru', canonicalName: 'Orochimaru', aliases: [] },
    ],
    rawMostObviousAnswer: 'Jiraiya',
    audit: {
      level: 11,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: false,
      totalCanonicalMatchesInCanon: 3, // 3 unused > 2!
      auditSummary: 'Hay 3 Sannin libres.',
      candidateVerdicts: [
        { canonicalName: 'Jiraiya', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
        { canonicalName: 'Tsunade', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
        { canonicalName: 'Orochimaru', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
      ],
    },
    usedAnswers: usedOne,
  });
  assert.equal(threeOnFloor11.ok, false);

  // Floor 11: once 1 of the 3 Sannin is already used -> strictly 2 unused remain -> ACCEPTED!
  const twoOnFloor11 = pruneAndValidateCandidateAnswers({
    prompt: 'Nombra un miembro del trío original de los Sannin Legendarios de Konoha.',
    targetFloor: 11,
    proposedAnswers: [
      { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: [] },
      { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: [] },
      { canonicalId: 'orochimaru', canonicalName: 'Orochimaru', aliases: [] },
    ],
    rawMostObviousAnswer: 'Jiraiya',
    audit: {
      level: 11,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: false,
      totalCanonicalMatchesInCanon: 3, // 3 - 1 used = 2 <= 2!
      auditSummary: 'Quedan 2 Sannin libres.',
      candidateVerdicts: [
        { canonicalName: 'Jiraiya', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
        { canonicalName: 'Tsunade', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
        { canonicalName: 'Orochimaru', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Sannin.' },
      ],
    },
    usedAnswers: [
      {
        level: 2,
        canonicalId: 'jiraiya',
        canonicalName: 'Jiraiya',
        rawInput: 'Jiraiya',
        aliases: [],
      },
    ],
  });
  assert.equal(twoOnFloor11.ok, true);
  assert.equal(twoOnFloor11.unusedEscapeCount, 2);
});

test('Zero duplicate or conceptually paraphrased questions across all 36 topics in Classic Mode, Continuous Floors 1–12, thematic pools, and AI merges', () => {
  for (const topic of ALL_TOPICS) {
    // 1. Deduplicated thematic pool itself must have zero text or answer-set concept duplicates
    const pool = getThematicQuestionPool(topic.id);
    for (let i = 0; i < pool.length; i += 1) {
      for (let j = i + 1; j < pool.length; j += 1) {
        assert.equal(
          isNearDuplicatePrompt(pool[i].prompt, [pool[j].prompt]),
          false,
          `Thematic pool for "${topic.id}" has near-duplicate prompts: "${pool[i].prompt}" vs "${pool[j].prompt}"`
        );
        assert.equal(
          haveNearIdenticalAnswerSet(pool[i].knownAnswers, pool[j].knownAnswers),
          false,
          `Thematic pool for "${topic.id}" has conceptual answer-set duplicate: "${pool[i].prompt}" vs "${pool[j].prompt}"`
        );
      }
    }

    // 2. Classic Mode Levels 1–7 must never repeat a question or concept within the same tower
    const classicTower = buildLocalTowerQuestions(topic.id);
    assert.equal(classicTower.length, 7);
    for (let i = 0; i < classicTower.length; i += 1) {
      for (let j = i + 1; j < classicTower.length; j += 1) {
        assert.equal(
          isConceptuallyDuplicateQuestion(classicTower[j], [classicTower[i]]),
          false,
          `Classic tower for "${topic.id}" duplicated L${classicTower[i].level} ("${classicTower[i].prompt}") and L${classicTower[j].level} ("${classicTower[j].prompt}")`
        );
      }
    }

    // 3. Continuous Mode Floors 1–12 must never repeat a question or concept within a match
    const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, []);
    const runQuestions: TowerQuestion[] = [...seedQuestions];
    const usedAnswers: UsedAnswerRecord[] = [];
    for (const q of seedQuestions) {
      const pick = q.knownAnswers.find(
        (ka) => !usedAnswers.some((u) => u.canonicalId === ka.canonicalId)
      );
      if (pick) {
        usedAnswers.push({
          level: q.level,
          canonicalId: pick.canonicalId,
          canonicalName: pick.canonicalName,
          rawInput: pick.canonicalName,
          aliases: pick.aliases,
          questionPrompt: q.prompt,
        });
      }
    }

    const floor7 = selectPredictiveFloor7Question({
      topicId: topic.id,
      usedAnswers,
      askedPrompts: runQuestions.map((q) => q.prompt),
      askedQuestions: runQuestions,
    });
    runQuestions.push(floor7);
    const f7Pick = floor7.knownAnswers.find(
      (ka) => !usedAnswers.some((u) => u.canonicalId === ka.canonicalId)
    );
    if (f7Pick) {
      usedAnswers.push({
        level: 7,
        canonicalId: f7Pick.canonicalId,
        canonicalName: f7Pick.canonicalName,
        rawInput: f7Pick.canonicalName,
        aliases: f7Pick.aliases,
        questionPrompt: floor7.prompt,
      });
    }

    for (let floor = 8; floor <= 12; floor += 1) {
      const nextQ = buildInfiniteLocalFallbackQuestion({
        topicId: topic.id,
        targetLevel: floor,
        usedAnswers,
        askedPrompts: runQuestions.map((q) => q.prompt),
        askedQuestions: runQuestions,
        alreadyTargetedIds: runQuestions
          .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
          .map((q) => q.mostObviousCanonicalId),
      });
      runQuestions.push(nextQ);
      const pick = nextQ.knownAnswers.find(
        (ka) => !usedAnswers.some((u) => u.canonicalId === ka.canonicalId)
      );
      if (pick) {
        usedAnswers.push({
          level: floor,
          canonicalId: pick.canonicalId,
          canonicalName: pick.canonicalName,
          rawInput: pick.canonicalName,
          aliases: pick.aliases,
          questionPrompt: nextQ.prompt,
        });
      }
    }

    for (let i = 0; i < runQuestions.length; i += 1) {
      for (let j = i + 1; j < runQuestions.length; j += 1) {
        assert.equal(
          isConceptuallyDuplicateQuestion(runQuestions[j], [runQuestions[i]]),
          false,
          `Continuous run for "${topic.id}" duplicated Floor ${runQuestions[i].level} ("${runQuestions[i].prompt}") and Floor ${runQuestions[j].level} ("${runQuestions[j].prompt}")`
        );
      }
    }
  }

  // 4. mergeUniqueUpcomingQuestions must intercept and replace an incoming paraphrased AI duplicate
  const { seedQuestions } = buildInfiniteSeedQuestions('blue-lock', []);
  const firstSeed = seedQuestions[0];
  const paraphrasedIncoming: TowerQuestion = {
    ...firstSeed,
    id: 'ai-dup-8',
    level: 8,
    prompt: `${firstSeed.prompt} (versión alternativa)`,
  };
  const merged = mergeUniqueUpcomingQuestions({
    existing: seedQuestions,
    incoming: [paraphrasedIncoming],
    topicId: 'blue-lock',
    usedAnswers: [],
  });
  const addedFloor8 = merged.find((q) => q.level === 8);
  assert.ok(addedFloor8, 'Merged queue must still fill Floor 8');
  assert.equal(
    isConceptuallyDuplicateQuestion(addedFloor8, seedQuestions),
    false,
    'Merged Floor 8 must replace a paraphrased duplicate with a genuinely unique question'
  );
});

test('Simplified soundtrack keeps THE TOWER THEME unchanged and plays continuously across screens', () => {
  // 1. Menu track (THE TOWER THEME) must remain completely untouched
  const menuTrack = getMenuThemeTrack();
  assert.equal(menuTrack.id, 'menu');
  assert.equal(menuTrack.title, 'THE TOWER THEME');
  assert.equal(menuTrack.bpm, 104);
  assert.equal(menuTrack.keySignature, 'D Dorian');
  assert.equal(menuTrack.bars, 28);
  assert.equal(menuTrack.channels.length, 7);

  const menuDuration = getTrackLoopDurationSeconds(menuTrack);
  assert.ok(
    menuDuration >= 60 && menuDuration <= 70,
    `Expected ~64.6s loop, got ${menuDuration.toFixed(2)}s`
  );
  const menuTotalSteps = getTrackTotalSteps(menuTrack);
  for (const ch of menuTrack.channels) {
    assert.ok(ch.events.length > 0);
    for (const ev of ch.events) {
      assert.ok(ev.step >= 0 && ev.step < menuTotalSteps);
      if (!ch.waveform.startsWith('noise-')) {
        const freq = noteToFreq(ev.note);
        assert.ok(Number.isFinite(freq) && freq > 20 && freq < 8000);
      }
    }
  }

  // 2. Settings defaults and sanitization ignore stale legacy openingSelections keys
  assert.equal(DEFAULT_AUDIO_SETTINGS.musicVolume, 0.25);
  assert.equal(DEFAULT_SETTINGS.musicVolume, 0.25);
  assert.equal(clampMusicVolume(1.8), 1);
  assert.equal(clampMusicVolume(-0.4), 0);
  assert.equal(clampMusicVolume(Number.NaN), 0.25);

  const sanitized = sanitizeAudioSettings({
    musicEnabled: true,
    musicVolume: 0.4,
    masterMuted: false,
    openingSelections: { 'dragon-ball': 'legacy-track' },
  } as unknown as Partial<typeof DEFAULT_AUDIO_SETTINGS>);
  assert.deepEqual(sanitized, {
    musicEnabled: true,
    musicVolume: 0.4,
    soundEnabled: true,
    masterMuted: false,
  });

  // 3. MusicManager safely tracks mute/volume/pause state in headless environments
  const manager = new MusicManager();
  manager.applySettings({
    musicEnabled: true,
    musicVolume: 0.25,
    masterMuted: false,
  });
  assert.equal(manager.isMusicAudible(), true);
  manager.setPaused(true);
  assert.equal(manager.isMusicAudible(), true);
  manager.setPaused(false);
  manager.applySettings({
    musicEnabled: true,
    musicVolume: 0.25,
    masterMuted: true,
  });
  assert.equal(manager.isMusicAudible(), false);
  manager.dispose();
});

test('Online RoomManager runs 3s synchronized intro cover before starting the 30s turn clock', async () => {
  const manager = new RoomManager({ useAi: false, introDurationMs: 60 });
  try {
    const hostSocket = createMockSocket();
    const guestSocket = createMockSocket();

    const created = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'Goku',
        topicMode: 'manual',
        selectedTopicId: 'dragon-ball',
      },
      hostSocket
    );
    assert.ok(created);
    const joined = manager.joinRoom(
      { code: created.code, playerName: 'Vegeta' },
      guestSocket
    );
    assert.ok(joined);

    assert.equal(
      manager.startMatch(
        {
          code: created.code,
          playerId: created.playerId,
          playerToken: created.playerToken,
        },
        hostSocket
      ),
      true
    );

    const introMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(introMsg && introMsg.type === 'room:state');
    assert.equal(introMsg.state.phase, 'intro');
    assert.equal(introMsg.state.currentTopicId, 'dragon-ball');
    assert.equal(introMsg.state.introSource, 'manual');
    assert.equal(typeof introMsg.state.introEndsAt, 'number');
    assert.equal(
      introMsg.state.turnEndsAt,
      null,
      '30s turn timer must not start during the 3-second intro cover'
    );

    // Wait for intro cover to complete
    await new Promise((resolve) => setTimeout(resolve, 110));

    const playMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(playMsg && playMsg.type === 'room:state');
    assert.equal(playMsg.state.phase, 'playing');
    assert.equal(playMsg.state.introEndsAt, null);
    assert.equal(
      typeof playMsg.state.turnEndsAt,
      'number',
      '30s turn timer must begin once intro cover transitions into playing'
    );
  } finally {
    manager.dispose();
  }
});

test('Online RoomManager freezes turn clock while AI validates and restores exact remaining time on rejection or connection error', async () => {
  const pendingResolvers: Array<(verdict: ValidationResult) => void> = [];

  const manager = new RoomManager({
    useAi: true,
    introDurationMs: 0,
    validateAnswer: async () =>
      new Promise<ValidationResult>((resolve) => {
        pendingResolvers.push(resolve);
      }),
  });

  try {
    const hostSocket = createMockSocket();
    const guestSocket = createMockSocket();

    const created = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'Luffy',
        topicMode: 'manual',
        selectedTopicId: 'one-piece',
      },
      hostSocket
    );
    assert.ok(created);
    const joined = manager.joinRoom(
      { code: created.code, playerName: 'Zoro' },
      guestSocket
    );
    assert.ok(joined);

    manager.startMatch(
      {
        code: created.code,
        playerId: created.playerId,
        playerToken: created.playerToken,
      },
      hostSocket
    );

    const playMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(playMsg && playMsg.type === 'room:state');
    assert.equal(playMsg.state.phase, 'playing');

    const activeId = playMsg.state.activePlayerId;
    const active =
      activeId === created.playerId
        ? { id: created.playerId, token: created.playerToken, sock: hostSocket }
        : { id: joined.playerId, token: joined.playerToken, sock: guestSocket };

    // Wait 120ms so remaining time is slightly below 30s
    await new Promise((resolve) => setTimeout(resolve, 120));

    // Start async answer validation (stays in-flight until we resolve it)
    const submitPromise = manager.submitAnswer(
      {
        code: created.code,
        playerId: active.id,
        playerToken: active.token,
        answer: 'Respuesta de prueba desconocida',
      },
      active.sock
    );

    const validatingMsg = [...guestSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(validatingMsg && validatingMsg.type === 'room:state');
    assert.equal(validatingMsg.state.isValidating, true);
    assert.equal(
      validatingMsg.state.turnEndsAt,
      null,
      'turnEndsAt must be null while validating so clients freeze the clock'
    );
    assert.ok(
      typeof validatingMsg.state.pausedRemainingMs === 'number' &&
        validatingMsg.state.pausedRemainingMs > 25_000 &&
        validatingMsg.state.pausedRemainingMs <= 30_000,
      'pausedRemainingMs must capture exact frozen milliseconds while validating'
    );
    const frozenMs = validatingMsg.state.pausedRemainingMs;

    // Simulate slow 180ms validator response returning a connectionError
    await new Promise((resolve) => setTimeout(resolve, 180));
    const resolveValidator = pendingResolvers.shift();
    assert.ok(resolveValidator, 'Mock validator should be awaiting resolution');
    resolveValidator({
      isValid: false,
      alreadyUsed: false,
      canonicalId: '',
      canonicalAnswer: '',
      confidence: 0,
      reason: 'Error temporal de conexión con el validador de IA.',
      source: 'gemini',
      connectionError: true,
    });

    await submitPromise;

    const resumedMsg = [...hostSocket.messages]
      .reverse()
      .find((m) => m.type === 'room:state');
    assert.ok(resumedMsg && resumedMsg.type === 'room:state');
    assert.equal(resumedMsg.state.isValidating, false);
    assert.equal(resumedMsg.state.pausedRemainingMs, null);
    assert.equal(resumedMsg.state.feedback?.type, 'error');
    assert.equal(typeof resumedMsg.state.turnEndsAt, 'number');

    const resumedRemaining = resumedMsg.state.turnEndsAt! - Date.now();
    assert.ok(
      Math.abs(resumedRemaining - frozenMs) < 150,
      `Timer should resume from frozen ${frozenMs}ms without losing the 180ms validation wait (got ${resumedRemaining}ms)`
    );
  } finally {
    manager.dispose();
  }
});

test('Gemini validator helpers safely parse fenced JSON, rank non-deprecated fallback models, and gate thinkingConfig', () => {
  // 1. JSON fence extraction handles fenced and prefixed responses safely
  assert.equal(
    extractJsonObjectText('```json\n{"isValid":true,"confidence":0.95}\n```'),
    '{"isValid":true,"confidence":0.95}'
  );
  assert.equal(
    extractJsonObjectText('Veredicto: {"isValid": false, "reason": "No aplica"} listo.'),
    '{"isValid": false, "reason": "No aplica"}'
  );

  // 2. Runtime model ranking excludes deprecated 1.5/2.0, vision/tts/embedding, deduplicates dated snapshots,
  // and prioritizes stable GA free-tier flash-lite/flash before preview variants
  const ranked = rankDiscoveredGeminiModels([
    'models/gemini-1.5-flash',
    'models/gemini-2.0-flash',
    'models/gemini-2.5-flash-tts',
    'models/text-embedding-004',
    'models/gemini-2.5-pro',
    'models/gemini-2.5-flash',
    'models/gemini-2.5-flash-lite',
    'models/gemini-2.5-flash-lite-preview-06-17',
    'models/gemini-2.5-flash-001',
    'models/gemini-3.1-flash-lite-preview',
  ]);
  assert.deepEqual(ranked, [
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-3.1-flash-lite-preview',
    'gemini-2.5-pro',
  ]);

  // 3. ThinkingLevel config is strictly applied only to Gemini 3/4 models
  assert.ok(buildThinkingConfigForModel('gemini-3.1-flash-lite', 'minimal'));
  assert.ok(buildThinkingConfigForModel('gemini-4-hydrogen', 'low'));
  assert.equal(buildThinkingConfigForModel('gemini-2.5-flash-lite', 'minimal'), undefined);
  assert.equal(buildThinkingConfigForModel('gemini-2.5-flash', 'low'), undefined);
});

test('Gemini error classifier distinguishes limit: 0 from rate limits, classifies all failure modes, and redacts secrets', () => {
  const secretMsg =
    'Request failed for https://generativelanguage.googleapis.com/v1beta/models?key=AIzaSyDummySecretKey1234567890 with Bearer eyJhbGciOiJIUzI1NiJ9.token';
  const redacted = sanitizeErrorSummary(secretMsg);
  assert.ok(!redacted.includes('AIzaSyDummySecretKey1234567890'));
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(redacted.includes('[REDACTED]'));

  const limitZero = classifyGeminiError(
    new Error(
      '429 RESOURCE_EXHAUSTED: Quota exceeded for metric generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0'
    )
  );
  assert.equal(limitZero.code, '429_LIMIT_ZERO');
  assert.equal(limitZero.isZeroFreeQuota, true);

  const rpmLimit = classifyGeminiError(
    new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for requests per minute')
  );
  assert.equal(rpmLimit.code, '429_RATE_LIMIT');
  assert.equal(rpmLimit.isZeroFreeQuota, false);
  assert.equal(rpmLimit.isDailyLimit, false);

  const dailyLimit = classifyGeminiError(
    new Error('429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel exceeded')
  );
  assert.equal(dailyLimit.code, '429_RATE_LIMIT');
  assert.equal(dailyLimit.isDailyLimit, true);

  assert.equal(
    classifyGeminiError(new Error('404 NOT_FOUND: models/gemini-4-hydrogen is not found')).code,
    '404_NOT_FOUND'
  );
  assert.equal(
    classifyGeminiError(new Error('403 PERMISSION_DENIED: API_KEY_INVALID')).code,
    '403_AUTH'
  );
  assert.equal(
    classifyGeminiError(new Error('503 UNAVAILABLE: model is overloaded')).code,
    '503_OVERLOADED'
  );
  assert.equal(
    classifyGeminiError(new Error('TIMEOUT (9500ms) on gemini-2.5-flash-lite')).code,
    'TIMEOUT'
  );
  assert.equal(
    classifyGeminiError(new Error('JSON_PARSE: Unexpected token < in JSON')).code,
    'JSON_PARSE'
  );
  assert.equal(
    classifyGeminiError(new Error('400 INVALID_ARGUMENT: thinkingConfig is not supported')).code,
    '400_BAD_REQUEST'
  );
});

test('runAcrossModels pins the first working discovered model, quarantines 404/limit:0 models, and makes only 1 call on subsequent validations', async () => {
  resetGeminiRuntimeStateForTests();
  try {
    const firstCallModels: string[] = [];
    const firstResult = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
      async (model) => {
        firstCallModels.push(model);
        if (model === 'gemini-3.1-flash-lite') {
          throw new Error('404 NOT_FOUND: models/gemini-3.1-flash-lite is not found');
        }
        if (model === 'gemini-4-hydrogen') {
          throw new Error('429 RESOURCE_EXHAUSTED: free_tier_requests, limit: 0');
        }
        if (model === 'gemini-2.5-flash-lite') {
          return { isValid: true, usedModel: model };
        }
        throw new Error(`Unexpected model ${model}`);
      },
      {
        discoverModels: async () => [
          'models/gemini-2.5-flash-lite',
          'models/gemini-2.5-flash',
          'models/gemini-2.0-flash',
        ],
      }
    );

    assert.equal(firstResult.usedModel, 'gemini-2.5-flash-lite');
    assert.deepEqual(firstCallModels, [
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
      'gemini-2.5-flash-lite',
    ]);

    const diag = getGeminiHealthDiagnostics();
    assert.equal(diag.pinnedModel, 'gemini-2.5-flash-lite');
    assert.equal(diag.lastSuccessModel, 'gemini-2.5-flash-lite');
    assert.equal(diag.lastError, null);
    assert.ok(diag.quarantinedModels.includes('gemini-3.1-flash-lite'));
    assert.ok(diag.quarantinedModels.includes('gemini-4-hydrogen'));

    // Second request MUST call only the pinned working model in strictly 1 API call
    const secondCallModels: string[] = [];
    const secondResult = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
      async (model) => {
        secondCallModels.push(model);
        return { isValid: false, usedModel: model };
      },
      {
        discoverModels: async () => {
          throw new Error('Discovery must not be called again when pinned model succeeds');
        },
      }
    );

    assert.equal(secondResult.usedModel, 'gemini-2.5-flash-lite');
    assert.deepEqual(secondCallModels, ['gemini-2.5-flash-lite']);
  } finally {
    resetGeminiRuntimeStateForTests();
  }
});

test('runAcrossModels retries 400_BAD_REQUEST once without thinkingConfig and falls back on JSON_PARSE errors', async () => {
  resetGeminiRuntimeStateForTests();
  try {
    const attempts: Array<{ model: string; disableThinking: boolean }> = [];
    const recoveredFrom400 = await runAcrossModels(
      ['gemini-3.1-flash-lite'],
      async (model, ctx) => {
        attempts.push({ model, disableThinking: ctx.disableThinking });
        if (!ctx.disableThinking) {
          throw new Error('400 INVALID_ARGUMENT: thinkingConfig not supported');
        }
        return 'ok-without-thinking';
      }
    );

    assert.equal(recoveredFrom400, 'ok-without-thinking');
    assert.deepEqual(attempts, [
      { model: 'gemini-3.1-flash-lite', disableThinking: false },
      { model: 'gemini-3.1-flash-lite', disableThinking: true },
    ]);

    resetGeminiRuntimeStateForTests();

    const jsonAttempts: string[] = [];
    const recoveredFromJson = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'],
      async (model) => {
        jsonAttempts.push(model);
        if (model === 'gemini-3.1-flash-lite') {
          throw new Error('JSON_PARSE: Unexpected token N in JSON');
        }
        return { parsed: true, model };
      }
    );

    assert.deepEqual(recoveredFromJson, { parsed: true, model: 'gemini-2.5-flash-lite' });
    assert.deepEqual(jsonAttempts, ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite']);
    assert.equal(getGeminiHealthDiagnostics().pinnedModel, 'gemini-2.5-flash-lite');
  } finally {
    resetGeminiRuntimeStateForTests();
  }
});




