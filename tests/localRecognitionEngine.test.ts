import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  damerauLevenshteinDistance,
  validateAnswerLocally,
} from '../src/game/matcher.ts';
import { getThematicQuestionPool } from '../src/game/questionBank.ts';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types.ts';
import { ApprovedAliasIndex } from '../src/server/approvedAliasIndex.ts';
import { AnswerLearningRepository } from '../src/server/db/answerLearningRepository.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import {
  resetGeminiRuntimeStateForTests,
  validateAnswerWithAI,
} from '../src/server/geminiService.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function makeMultiAnimeQuestion(): TowerQuestion {
  return {
    id: 'q-t42-test',
    level: 2,
    topicId: 'shonen',
    topicName: 'Shonen',
    difficulty: 'Fácil',
    prompt: 'Nombra un personaje famoso de Shonen.',
    mostObviousAnswer: 'Naruto Uzumaki',
    mostObviousCanonicalId: 'naruto-uzumaki',
    obviousAnswers: ['Naruto Uzumaki', 'Monkey D. Luffy', 'Vegeta'],
    referenceNotes: '',
    knownAnswers: [
      {
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        aliases: ['Luffy'],
      },
      {
        canonicalId: 'roronoa-zoro',
        canonicalName: 'Roronoa Zoro',
        aliases: ['Zoro'],
      },
      {
        canonicalId: 'naruto-uzumaki',
        canonicalName: 'Naruto Uzumaki',
        aliases: ['Naruto'],
      },
      {
        canonicalId: 'vegeta',
        canonicalName: 'Vegeta',
        aliases: ['Príncipe Vegeta'],
      },
      {
        canonicalId: 'androide-17',
        canonicalName: 'Androide 17',
        aliases: ['Android 17'],
      },
      {
        canonicalId: 'androide-18',
        canonicalName: 'Androide 18',
        aliases: ['Android 18'],
      },
      {
        canonicalId: 'maki-zenin',
        canonicalName: 'Maki Zenin',
        aliases: ['Maki'],
      },
      {
        canonicalId: 'mai-zenin',
        canonicalName: 'Mai Zenin',
        aliases: ['Mai'],
      },
      {
        canonicalId: 'gon-freecss',
        canonicalName: 'Gon Freecss',
        aliases: ['Gon'],
      },
      {
        canonicalId: 'ging-freecss',
        canonicalName: 'Ging Freecss',
        aliases: ['Ging'],
      },
      {
        canonicalId: 'genos',
        canonicalName: 'Genos',
        aliases: [],
      },
      {
        canonicalId: 'shiro',
        canonicalName: 'Shiro',
        aliases: [],
      },
    ],
  };
}

async function seedAliasCandidate(
  db: PgliteTestDatabase,
  params: {
    topicId: string;
    canonicalId: string;
    canonicalName: string;
    aliasNormalized: string;
    status: 'pending' | 'candidate' | 'approved' | 'rejected' | 'conflicted' | 'revoked';
  }
): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(
    `
    INSERT INTO alias_candidates (
      id, topic_id, canonical_id, canonical_name, alias_raw, alias_normalized,
      status, observation_count, distinct_accounts_count, distinct_matches_count,
      confidence_sum, avg_confidence, last_confidence, last_model, last_source
    )
    VALUES ($1, $2, $3, $4, $5, $5, $6, 3, 3, 2, 2.8, 0.93, 0.93, 'gemini-3.1-flash-lite', 'gemini')
    `,
    [
      id,
      params.topicId,
      params.canonicalId,
      params.canonicalName,
      params.aliasNormalized,
      params.status,
    ]
  );
  return id;
}

describe('T4.2 — Motor inteligente de reconocimiento local', () => {
  const dbsToClose: PgliteTestDatabase[] = [];

  afterEach(async () => {
    resetGeminiRuntimeStateForTests();
    while (dbsToClose.length > 0) {
      const db = dbsToClose.pop();
      if (db) await db.close();
    }
  });

  it('1 y 2. Reconoce alias estáticos existentes y alias dinámicos aprobados', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    await seedAliasCandidate(db, {
      topicId: 'shonen',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'sombrero de paja',
      status: 'approved',
    });

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const q = makeMultiAnimeQuestion();
    const staticHit = validateAnswerLocally('Luffy', q, [], {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
    });
    expect(staticHit?.isValid).toBe(true);
    expect(staticHit?.canonicalId).toBe('monkey-d-luffy');

    const dynamicHit = validateAnswerLocally('Sombrero de Paja', q, [], {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
    });
    expect(dynamicHit?.isValid).toBe(true);
    expect(dynamicHit?.canonicalId).toBe('monkey-d-luffy');
  });

  it('3 y 4. Rechaza candidatos pendientes/conflicted/rejected y aísla alias por temática', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    await seedAliasCandidate(db, {
      topicId: 'shonen',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'mugiwara pendiente',
      status: 'pending',
    });
    await seedAliasCandidate(db, {
      topicId: 'shonen',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'mugiwara conflicto',
      status: 'conflicted',
    });
    await seedAliasCandidate(db, {
      topicId: 'one-piece',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'quinto emperador',
      status: 'approved',
    });

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const shonenQ = makeMultiAnimeQuestion();
    expect(
      validateAnswerLocally('mugiwara pendiente', shonenQ, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
      })
    ).toBeNull();
    expect(
      validateAnswerLocally('mugiwara conflicto', shonenQ, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
      })
    ).toBeNull();
    // Approved in 'one-piece' MUST NOT leak into 'shonen'
    expect(
      validateAnswerLocally('quinto emperador', shonenQ, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
      })
    ).toBeNull();
  });

  it('5, 6, 7, 8 y 9. Reconoce Lufi, Zollo, Narutto, Vegeeta y transposiciones (Naurto)', () => {
    const q = makeMultiAnimeQuestion();

    const cases: Array<[string, string]> = [
      ['Lufi', 'monkey-d-luffy'],
      ['Zollo', 'roronoa-zoro'],
      ['Narutto', 'naruto-uzumaki'],
      ['Vegeeta', 'vegeta'],
      ['Naurto', 'naruto-uzumaki'],
    ];

    for (const [input, expectedCanonicalId] of cases) {
      const res = validateAnswerLocally(input, q, []);
      expect(res, `Expected local match for "${input}"`).not.toBeNull();
      expect(res?.isValid).toBe(true);
      expect(res?.canonicalId).toBe(expectedCanonicalId);
      expect(res?.source).toBe('local');
    }

    expect(damerauLevenshteinDistance('naurto', 'naruto')).toBe(1);
  });

  it('10, 11 y 12. Bloquea nombres cortos ambiguos, empates de similitud y firmas numéricas incompatibles', () => {
    const q = makeMultiAnimeQuestion();

    // Exact matches for Mai and Maki work
    expect(validateAnswerLocally('Mai', q, [])?.canonicalId).toBe('mai-zenin');
    expect(validateAnswerLocally('Maki', q, [])?.canonicalId).toBe('maki-zenin');

    // Short / near-collision names must NOT cross-match or falsely match
    expect(validateAnswerLocally('Genus', q, [])).toBeNull();
    expect(validateAnswerLocally('Shiroe', q, [])).toBeNull();

    // Two characters with identical fuzzy distance (1) to "Kuroka" -> ambiguous -> null (defer to Gemini)
    const ambiguousQ: TowerQuestion = {
      ...q,
      knownAnswers: [
        { canonicalId: 'char-1', canonicalName: 'Kuroko', aliases: [] },
        { canonicalId: 'char-2', canonicalName: 'Kuroda', aliases: [] },
      ],
    };
    expect(validateAnswerLocally('Kuroka', ambiguousQ, [])).toBeNull();

    // Incompatible numeric signatures
    const used18: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'androide-18',
        canonicalName: 'Androide 18',
        rawInput: 'Androide 18',
        aliases: ['Android 18'],
      },
    ];
    const res17 = validateAnswerLocally('Androide 17', q, used18);
    expect(res17?.isValid).toBe(true);
    expect(res17?.canonicalId).toBe('androide-17');
  });

  it('13 y 17. Retira alias revocados y actualiza el índice periódicamente', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const id = await seedAliasCandidate(db, {
      topicId: 'shonen',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'capitan goma',
      status: 'approved',
    });

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, {
      refreshIntervalMs: 1_000,
      autoStartTimer: false,
    });
    await index.refreshNow();

    const q = makeMultiAnimeQuestion();
    expect(
      validateAnswerLocally('capitan goma', q, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
      })?.isValid
    ).toBe(true);

    // Revoke in DB and refresh
    await db.query(
      `UPDATE alias_candidates SET status = 'revoked', revoked_at = NOW() WHERE id = $1`,
      [id]
    );
    await index.refreshNow();

    expect(
      validateAnswerLocally('capitan goma', q, [], {
        dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
      })
    ).toBeNull();
    index.stop();
  });

  it('14. Respeta respuestas ya selladas en usedAnswers incluso vía alias dinámico o error ortográfico', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    await seedAliasCandidate(db, {
      topicId: 'shonen',
      canonicalId: 'monkey-d-luffy',
      canonicalName: 'Monkey D. Luffy',
      aliasNormalized: 'mugiwara',
      status: 'approved',
    });

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const q = makeMultiAnimeQuestion();
    const used: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        rawInput: 'Luffy',
        aliases: ['Luffy'],
      },
    ];

    const dynDup = validateAnswerLocally('mugiwara', q, used, {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('shonen'),
    });
    expect(dynDup?.isValid).toBe(false);
    expect(dynDup?.alreadyUsed).toBe(true);

    const typoDup = validateAnswerLocally('Lufi', q, used);
    expect(typoDup?.isValid).toBe(false);
    expect(typoDup?.alreadyUsed).toBe(true);
  });

  it('15 y 16. Tolera PostgreSQL no disponible y tabla 005 inexistente (42P01)', async () => {
    // 15. DisabledDatabase
    const disabledRepo = new AnswerLearningRepository(new DisabledDatabase());
    const disabledIndex = new ApprovedAliasIndex(disabledRepo, { autoStartTimer: false });
    await expect(disabledIndex.refreshNow()).resolves.toBeUndefined();
    expect(disabledIndex.getStats().aliasCount).toBe(0);

    // 16. Database with migrations 001-004 only (missing 005 -> 42P01)
    const pg = new PGlite();
    const db = new PgliteTestDatabase(pg);
    dbsToClose.push(db);
    // Run only 001 by executing a minimal table without alias_candidates
    await db.query(`CREATE TABLE IF NOT EXISTS dummy_only (id INT PRIMARY KEY)`);

    const repo = new AnswerLearningRepository(db);
    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await expect(index.refreshNow()).resolves.toBeUndefined();
    expect(index.getStats().missingTableDetected).toBe(true);

    // Local matcher continues operating with static catalog
    const q = makeMultiAnimeQuestion();
    expect(validateAnswerLocally('Lufi', q, [])?.canonicalId).toBe('monkey-d-luffy');
  });

  it('18 y 19. Cero consultas a Gemini en coincidencia local segura y fallback correcto cuando es ambigua/desconocida', async () => {
    const q = makeMultiAnimeQuestion();

    // 18. Local match resolves without needing Gemini or emitting learning events
    let observerCalls = 0;
    const localRes = await validateAnswerWithAI({
      userAnswer: 'Narutto',
      question: q,
      usedAnswers: [],
      learningObserver: () => {
        observerCalls += 1;
      },
    });
    expect(localRes.isValid).toBe(true);
    expect(localRes.source).toBe('local');
    expect(localRes.canonicalId).toBe('naruto-uzumaki');
    expect(observerCalls).toBe(0);

    // 19. Unknown/ambiguous answer falls through past validateAnswerLocally to Gemini layer
    // (without GEMINI_API_KEY in test env, returns local fallback message instead of false positive)
    const unknownRes = await validateAnswerWithAI({
      userAnswer: 'Genus',
      question: q,
      usedAnswers: [],
    });
    expect(unknownRes.isValid).toBe(false);
    expect(unknownRes.canonicalId).toBe('');
  });

  it('Benchmark controlado: mide cuántas consultas a Gemini se evitan con respuestas conocidas y typos frecuentes', () => {
    const q = makeMultiAnimeQuestion();
    const sampleInputs = [
      // Exact / case / accent variants (5)
      'Luffy',
      'Zoro',
      'Naruto',
      'Vegeta',
      'Androide 18',
      // Common typos / repeat collapse / transpositions / phonetic (5)
      'Lufi',
      'Zollo',
      'Narutto',
      'Vegeeta',
      'Naurto',
      // Truly unknown / ambiguous (2 -> must fall back to Gemini)
      'Genus',
      'Shiroe',
    ];

    let resolvedLocally = 0;
    let deferredToGemini = 0;
    for (const input of sampleInputs) {
      const verdict = validateAnswerLocally(input, q, []);
      if (verdict !== null) {
        resolvedLocally += 1;
      } else {
        deferredToGemini += 1;
      }
    }

    expect(resolvedLocally).toBe(10);
    expect(deferredToGemini).toBe(2);
  });
});
