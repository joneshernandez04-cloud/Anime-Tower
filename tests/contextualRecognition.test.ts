import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { validateAnswerLocally } from '../src/game/matcher.ts';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types.ts';
import { ApprovedAliasIndex } from '../src/server/approvedAliasIndex.ts';
import { AnswerLearningRepository } from '../src/server/db/answerLearningRepository.ts';
import {
  resetGeminiRuntimeStateForTests,
  validateAnswerWithAI,
} from '../src/server/geminiService.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function makeOshiNoKoIdolQuestion(includeKanna = false): TowerQuestion {
  const knownAnswers = [
    {
      canonicalId: 'ai-hoshino',
      canonicalName: 'Ai Hoshino',
      aliases: ['Ai'],
    },
    {
      canonicalId: 'kana-arima',
      canonicalName: 'Kana Arima',
      aliases: ['Kana'],
    },
    {
      canonicalId: 'ruby-hoshino',
      canonicalName: 'Ruby Hoshino',
      aliases: ['Ruby'],
    },
    {
      canonicalId: 'mem-cho',
      canonicalName: 'MEM-cho',
      aliases: ['Memcho'],
    },
  ];
  if (includeKanna) {
    knownAnswers.push({
      canonicalId: 'kanna-kamui',
      canonicalName: 'Kanna Kamui',
      aliases: ['Kanna'],
    });
  }

  return {
    id: 'q-oshi-no-ko-idol',
    level: 3,
    topicId: 'romance',
    topicName: 'Romance',
    difficulty: 'Fácil-intermedio',
    thematicTags: ['oshi-no-ko', 'idol'],
    prompt: 'Menciona una idol de Oshi no Ko.',
    mostObviousAnswer: 'Ai Hoshino',
    mostObviousCanonicalId: 'ai-hoshino',
    obviousAnswers: ['Ai Hoshino', 'Kana Arima', 'Ruby Hoshino'],
    knownAnswers,
    closedCanonicalPool: false,
    referenceNotes: 'Idols de B-Komachi en Oshi no Ko.',
  };
}

function makeClosedMarinefordQuestion(): TowerQuestion {
  return {
    id: 'q-marineford-admirals',
    level: 7,
    topicId: 'one-piece',
    topicName: 'One Piece',
    difficulty: 'Muy difícil',
    thematicTags: ['marineford', 'almirantes'],
    prompt: 'Nombra uno de los 3 Almirantes de la Marina presentes en Marineford.',
    mostObviousAnswer: 'Akainu',
    mostObviousCanonicalId: 'akainu',
    obviousAnswers: ['Akainu', 'Aokiji', 'Kizaru'],
    knownAnswers: [
      { canonicalId: 'akainu', canonicalName: 'Akainu', aliases: ['Sakazuki'] },
      { canonicalId: 'aokiji', canonicalName: 'Aokiji', aliases: ['Kuzan'] },
      { canonicalId: 'kizaru', canonicalName: 'Kizaru', aliases: ['Borsalino'] },
    ],
    closedCanonicalPool: true,
    referenceNotes: 'Únicamente los 3 Almirantes originales en Marineford.',
  };
}

function makeShonenQuestion(): TowerQuestion {
  return {
    id: 'q-shonen-context',
    level: 2,
    topicId: 'shonen',
    topicName: 'Shonen',
    difficulty: 'Fácil',
    prompt: 'Nombra un personaje icónico de Shonen.',
    mostObviousAnswer: 'Naruto Uzumaki',
    mostObviousCanonicalId: 'naruto-uzumaki',
    obviousAnswers: ['Naruto Uzumaki', 'Monkey D. Luffy', 'Roronoa Zoro', 'Vegeta'],
    knownAnswers: [
      { canonicalId: 'monkey-d-luffy', canonicalName: 'Monkey D. Luffy', aliases: ['Luffy'] },
      { canonicalId: 'roronoa-zoro', canonicalName: 'Roronoa Zoro', aliases: ['Zoro'] },
      { canonicalId: 'naruto-uzumaki', canonicalName: 'Naruto Uzumaki', aliases: ['Naruto'] },
      { canonicalId: 'vegeta', canonicalName: 'Vegeta', aliases: [] },
      { canonicalId: 'maki-zenin', canonicalName: 'Maki Zenin', aliases: ['Maki'] },
      { canonicalId: 'mai-zenin', canonicalName: 'Mai Zenin', aliases: ['Mai'] },
      { canonicalId: 'gon-freecss', canonicalName: 'Gon Freecss', aliases: ['Gon'] },
      { canonicalId: 'ging-freecss', canonicalName: 'Ging Freecss', aliases: ['Ging'] },
      { canonicalId: 'genos', canonicalName: 'Genos', aliases: [] },
      { canonicalId: 'shiro', canonicalName: 'Shiro', aliases: [] },
    ],
    closedCanonicalPool: false,
    referenceNotes: 'Personajes principales de shonen.',
  };
}

async function seedCandidate(
  db: PgliteTestDatabase,
  params: {
    topicId: string;
    canonicalId: string;
    canonicalName: string;
    aliasNormalized: string;
    status: 'pending' | 'approved';
  }
) {
  await db.query(
    `
    INSERT INTO alias_candidates (
      id, topic_id, canonical_id, canonical_name, alias_raw, alias_normalized,
      status, observation_count, distinct_accounts_count, distinct_matches_count,
      confidence_sum, avg_confidence, last_confidence, last_model, last_source
    )
    VALUES ($1, $2, $3, $4, $5, $5, $6, 3, 3, 2, 2.85, 0.95, 0.95, 'gemini-3.1-flash-lite', 'gemini')
    `,
    [
      crypto.randomUUID(),
      params.topicId,
      params.canonicalId,
      params.canonicalName,
      params.aliasNormalized,
      params.status,
    ]
  );
}

describe('T4.2.1 — Motor de reconocimiento contextual de respuestas', () => {
  const dbsToClose: PgliteTestDatabase[] = [];

  afterEach(async () => {
    resetGeminiRuntimeStateForTests();
    while (dbsToClose.length > 0) {
      const db = dbsToClose.pop();
      if (db) await db.close();
    }
  });

  it('1, 2 y 4. Reconoce "Kanna" como Kana Arima mediante alias estático dentro del contexto, ignorando otras franquicias', () => {
    const q = makeOshiNoKoIdolQuestion(false);
    const verdict = validateAnswerLocally('Kanna', q, []);
    expect(verdict?.isValid).toBe(true);
    expect(verdict?.canonicalId).toBe('kana-arima');
    expect(verdict?.canonicalAnswer).toBe('Kana Arima');
    expect(verdict?.source).toBe('local');
  });

  it('3. Si Kanna también es una respuesta canónica válida y la coincidencia es exacta, prevalece Kanna', () => {
    const q = makeOshiNoKoIdolQuestion(true);
    const verdict = validateAnswerLocally('Kanna', q, []);
    expect(verdict?.isValid).toBe(true);
    expect(verdict?.canonicalId).toBe('kanna-kamui');
    expect(verdict?.canonicalAnswer).toBe('Kanna Kamui');
  });

  it('5. Dos candidatos similares dentro de la misma pregunta producen una resolución ambigua (null -> Gemini)', () => {
    const q: TowerQuestion = {
      ...makeOshiNoKoIdolQuestion(false),
      knownAnswers: [
        { canonicalId: 'kuroko', canonicalName: 'Kuroko', aliases: [] },
        { canonicalId: 'kuroda', canonicalName: 'Kuroda', aliases: [] },
      ],
    };
    expect(validateAnswerLocally('Kuroka', q, [])).toBeNull();
  });

  it('6 y 7. Los alias dinámicos aprobados respetan el contexto (topic + entidad de la pregunta) y los pendientes no participan', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);

    // Approved alias for kana-arima in 'romance'
    await seedCandidate(db, {
      topicId: 'romance',
      canonicalId: 'kana-arima',
      canonicalName: 'Kana Arima',
      aliasNormalized: 'baking soda chan',
      status: 'approved',
    });
    // Approved alias for another entity NOT in the Marineford question
    await seedCandidate(db, {
      topicId: 'one-piece',
      canonicalId: 'roronoa-zoro',
      canonicalName: 'Roronoa Zoro',
      aliasNormalized: 'cazador de piratas',
      status: 'approved',
    });
    // Pending alias in 'romance' -> must NOT participate
    await seedCandidate(db, {
      topicId: 'romance',
      canonicalId: 'ai-hoshino',
      canonicalName: 'Ai Hoshino',
      aliasNormalized: 'madre idol',
      status: 'pending',
    });

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const oshiQ = makeOshiNoKoIdolQuestion(false);
    const marinefordQ = makeClosedMarinefordQuestion();

    // Valid contextual approved alias
    const hit = validateAnswerLocally('Baking Soda Chan', oshiQ, [], {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('romance'),
    });
    expect(hit?.isValid).toBe(true);
    expect(hit?.canonicalId).toBe('kana-arima');

    // Pending alias must NOT resolve locally
    expect(
      validateAnswerLocally('madre idol', oshiQ, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('romance'),
      })
    ).toBeNull();

    // Approved alias for roronoa-zoro in 'one-piece' must NOT resolve in Marineford admirals question
    expect(
      validateAnswerLocally('cazador de piratas', marinefordQ, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('one-piece'),
      })
    ).toBeNull();
  });

  it('8 y 9. Respuesta fuera de conjunto cerrado no se acepta; pregunta abierta delega desconocidas a Gemini sin rechazo automático', async () => {
    const closedQ = makeClosedMarinefordQuestion();
    // Outside closed pool -> not accepted locally, and without Gemini key falls back to rejected
    expect(validateAnswerLocally('Shanks', closedQ, [])).toBeNull();
    const closedFallback = await validateAnswerWithAI({
      userAnswer: 'Shanks',
      question: closedQ,
      usedAnswers: [],
    });
    expect(closedFallback.isValid).toBe(false);

    // Open question -> unknown answer returns null locally so Gemini can judge it
    const openQ = makeOshiNoKoIdolQuestion(false);
    expect(validateAnswerLocally('Kyoko Kirigiri', openQ, [])).toBeNull();
  });

  it('10. Respuestas selladas siguen bloqueadas aunque se escriban con errores ortográficos', () => {
    const oshiQ = makeOshiNoKoIdolQuestion(false);
    const usedKana: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'kana-arima',
        canonicalName: 'Kana Arima',
        rawInput: 'Kana',
        aliases: ['Kana'],
      },
    ];
    const dupKanna = validateAnswerLocally('Kanna', oshiQ, usedKana);
    expect(dupKanna?.isValid).toBe(false);
    expect(dupKanna?.alreadyUsed).toBe(true);

    const shonenQ = makeShonenQuestion();
    const usedLuffy: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        rawInput: 'Luffy',
        aliases: ['Luffy'],
      },
    ];
    const dupLufi = validateAnswerLocally('Lufi', shonenQ, usedLuffy);
    expect(dupLufi?.isValid).toBe(false);
    expect(dupLufi?.alreadyUsed).toBe(true);
  });

  it('11 y 12. Conserva Lufi, Zollo, Narutto, Vegeeta, Naurto y protecciones Mai/Maki, Gon/Ging, Genos/Genus, Shiro/Shiroe', () => {
    const shonenQ = makeShonenQuestion();

    expect(validateAnswerLocally('Lufi', shonenQ, [])?.canonicalId).toBe('monkey-d-luffy');
    expect(validateAnswerLocally('Zollo', shonenQ, [])?.canonicalId).toBe('roronoa-zoro');
    expect(validateAnswerLocally('Narutto', shonenQ, [])?.canonicalId).toBe('naruto-uzumaki');
    expect(validateAnswerLocally('Vegeeta', shonenQ, [])?.canonicalId).toBe('vegeta');
    expect(validateAnswerLocally('Naurto', shonenQ, [])?.canonicalId).toBe('naruto-uzumaki');

    expect(validateAnswerLocally('Mai', shonenQ, [])?.canonicalId).toBe('mai-zenin');
    expect(validateAnswerLocally('Maki', shonenQ, [])?.canonicalId).toBe('maki-zenin');
    expect(validateAnswerLocally('Gon', shonenQ, [])?.canonicalId).toBe('gon-freecss');
    expect(validateAnswerLocally('Ging', shonenQ, [])?.canonicalId).toBe('ging-freecss');
    expect(validateAnswerLocally('Genus', shonenQ, [])).toBeNull();
    expect(validateAnswerLocally('Shiroe', shonenQ, [])).toBeNull();
  });

  it('Benchmark contextualizado: mide consultas a Gemini evitadas en preguntas de distinto contexto', () => {
    const oshiQ = makeOshiNoKoIdolQuestion(false);
    const shonenQ = makeShonenQuestion();
    const closedQ = makeClosedMarinefordQuestion();

    const probeCases: Array<{ q: TowerQuestion; input: string }> = [
      { q: oshiQ, input: 'Kanna' }, // resolved locally -> Kana Arima
      { q: oshiQ, input: 'Ai' }, // resolved locally -> Ai Hoshino
      { q: oshiQ, input: 'Memcho' }, // resolved locally -> MEM-cho
      { q: shonenQ, input: 'Lufi' }, // resolved locally -> Monkey D. Luffy
      { q: shonenQ, input: 'Zollo' }, // resolved locally -> Roronoa Zoro
      { q: shonenQ, input: 'Narutto' }, // resolved locally -> Naruto Uzumaki
      { q: shonenQ, input: 'Vegeeta' }, // resolved locally -> Vegeta
      { q: shonenQ, input: 'Naurto' }, // resolved locally -> Naruto Uzumaki
      { q: closedQ, input: 'Sakazuki' }, // resolved locally -> Akainu
      { q: closedQ, input: 'Kuzan' }, // resolved locally -> Aokiji
      { q: shonenQ, input: 'Genus' }, // deferred to Gemini
      { q: closedQ, input: 'Shanks' }, // deferred to Gemini
    ];

    let resolvedLocally = 0;
    let deferredToGemini = 0;
    for (const c of probeCases) {
      if (validateAnswerLocally(c.input, c.q, []) !== null) {
        resolvedLocally += 1;
      } else {
        deferredToGemini += 1;
      }
    }

    expect(resolvedLocally).toBe(10);
    expect(deferredToGemini).toBe(2);
  });
});
