import { PGlite } from '@electric-sql/pglite';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findUsedCollision,
  slugifyCanonicalId,
  validateAnswerLocally,
} from '../src/game/matcher.ts';
import { getThematicQuestionPool } from '../src/game/questionBank.ts';
import {
  AnswerLearningService,
  isDescriptiveOrRoleNonAlias,
} from '../src/server/answerLearningService.ts';
import { AnswerLearningRepository } from '../src/server/db/answerLearningRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import type {
  DbHealthStatus,
  DbQueryExecutor,
  DbQueryResult,
  DbTransactionClient,
} from '../src/server/db/types.ts';

class PGliteDbAdapter implements DbQueryExecutor {
  public readonly driverName = 'pg' as const;
  private readonly pglite: PGlite;

  constructor(pglite: PGlite) {
    this.pglite = pglite;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = []
  ): Promise<DbQueryResult<T>> {
    const res = await this.pglite.query<T>(sql, params as unknown[]);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }

  public async withTransaction<T>(
    fn: (tx: DbTransactionClient) => Promise<T>
  ): Promise<T> {
    return this.pglite.transaction(async (tx) => {
      const client: DbTransactionClient = {
        query: async <R = Record<string, unknown>>(
          sql: string,
          params: readonly unknown[] = []
        ) => {
          const res = await tx.query<R>(sql, params as unknown[]);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return fn(client);
    });
  }

  public async ping(): Promise<DbHealthStatus> {
    await this.pglite.query('SELECT 1');
    return { configured: true, status: 'ok', driver: 'pg', latencyMs: 1 };
  }

  public async close(): Promise<void> {
    await this.pglite.close();
  }
}

async function createMigratedDb(): Promise<PGliteDbAdapter> {
  const pglite = new PGlite();
  const db = new PGliteDbAdapter(pglite);
  await runMigrations(db);
  return db;
}

describe('M2 — Endurecimiento del validador y normalización del catálogo', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('1. Rechaza localmente "segundo rey mago" en black-clover l6-a y conserva tolerancias ortográficas y ambigüedades seguras', () => {
    const blackCloverPool = getThematicQuestionPool('black-clover');
    const l6a = blackCloverPool.find((q) => q.id === 'black-clover-l6-a');
    expect(l6a).toBeDefined();

    // No debe aceptarse localmente como respuesta a la pregunta del grimorio de 4 o 5 hojas
    const localHit = validateAnswerLocally('segundo rey mago', l6a!, []);
    expect(localHit).toBeNull();

    // Tolerancias ortográficas obligatorias preservadas
    const opQ = getThematicQuestionPool('one-piece').find(
      (q) =>
        q.knownAnswers.some((ka) => ka.canonicalId === 'monkey-d-luffy') &&
        q.knownAnswers.some((ka) => ka.canonicalId === 'roronoa-zoro')
    )!;
    expect(validateAnswerLocally('Lufi', opQ, [])?.canonicalId).toBe('monkey-d-luffy');
    expect(validateAnswerLocally('Zollo', opQ, [])?.canonicalId).toBe('roronoa-zoro');

    const narutoQ = getThematicQuestionPool('naruto').find((q) =>
      q.knownAnswers.some((ka) => ka.canonicalId === 'naruto-uzumaki')
    )!;
    expect(validateAnswerLocally('Narutto', narutoQ, [])?.canonicalId).toBe('naruto-uzumaki');

    const dbzQ = getThematicQuestionPool('dragon-ball').find((q) =>
      q.knownAnswers.some((ka) => ka.canonicalId === 'vegeta')
    )!;
    expect(validateAnswerLocally('Vegeeta', dbzQ, [])?.canonicalId).toBe('vegeta');
  });

  it('2. Protege alias_candidates contra cargos/descripciones ("segundo rey mago") incluso si Gemini los asocia erróneamente', async () => {
    const db = await createMigratedDb();
    cleanups.push(() => db.close());

    const repo = new AnswerLearningRepository(db);
    const svc = new AnswerLearningService(repo, { autoStartTimer: false });

    const blackCloverPool = getThematicQuestionPool('black-clover');
    const l6a = blackCloverPool.find((q) => q.id === 'black-clover-l6-a')!;

    // Simula un falso positivo de Gemini asociando "segundo rey mago" a Lumiere
    const p1 = crypto.randomUUID();
    await db.query(
      `INSERT INTO players (id, username, username_normalized, display_name, password_hash, password_salt)
       VALUES ($1, 'u_m2_1', 'u_m2_1', 'U1', 'h', 's')`,
      [p1]
    );

    svc.recordGeminiOutcome({
      userAnswer: 'segundo rey mago',
      question: l6a,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Lumiere Silvamillion Clover',
      confidence: 0.96,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
      context: { accountPlayerId: p1, verifiedMatchKey: 'm-1' },
    });

    svc.recordGeminiOutcome({
      userAnswer: 'el hermano de asta',
      question: l6a,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Yuno',
      confidence: 0.92,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
      context: { accountPlayerId: p1, verifiedMatchKey: 'm-2' },
    });

    // Un alias legítimo SÍ debe registrarse
    svc.recordGeminiOutcome({
      userAnswer: 'LumiereFirst',
      question: l6a,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Lumiere Silvamillion Clover',
      confidence: 0.95,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
      context: { accountPlayerId: p1, verifiedMatchKey: 'm-3' },
    });

    await svc.flushOnce();
    const candidates = await repo.listAliasCandidates('black-clover');
    expect(candidates.some((c) => c.aliasNormalized.includes('segundo rey mago'))).toBe(false);
    expect(candidates.some((c) => c.aliasNormalized.includes('hermano de asta'))).toBe(false);
    expect(candidates.some((c) => c.aliasNormalized === 'lumierefirst')).toBe(true);

    // No bloquea entidades cuyo nombre propio incluye el término ("Capitán Ginyu")
    expect(isDescriptiveOrRoleNonAlias('capitan ginyu', 'Capitán Ginyu')).toBe(false);
    expect(isDescriptiveOrRoleNonAlias('la brava', 'La Brava')).toBe(false);
    expect(isDescriptiveOrRoleNonAlias('segundo rey mago', 'Lumiere Silvamillion Clover')).toBe(true);
    expect(isDescriptiveOrRoleNonAlias('rey mago', 'Lumiere Silvamillion Clover')).toBe(true);
    expect(isDescriptiveOrRoleNonAlias('hermano mayor', 'Itachi Uchiha')).toBe(true);
    expect(isDescriptiveOrRoleNonAlias('hokage', 'Naruto Uzumaki')).toBe(true);
  });

  it('3. Normaliza equivalencias de Re:ZERO bidireccionalmente y en usedAnswers sin fusionar entidades distintas', () => {
    for (const topicId of ['isekai', 'fantasia', 'manga-adaptaciones']) {
      const pool = getThematicQuestionPool(topicId);
      const q = pool.find((item) =>
        item.knownAnswers.some((ka) => ka.canonicalId === 're-zero')
      );
      expect(q).toBeDefined();

      const shortRes = validateAnswerLocally('Re:ZERO', q!, []);
      const fullRes = validateAnswerLocally(
        'Re:ZERO -Starting Life in Another World',
        q!,
        []
      );
      const jpRes = validateAnswerLocally(
        'Re:Zero kara Hajimeru Isekai Seikatsu',
        q!,
        []
      );

      expect(shortRes?.canonicalId).toBe('re-zero');
      expect(fullRes?.canonicalId).toBe('re-zero');
      expect(jpRes?.canonicalId).toBe('re-zero');

      // usedAnswers bloquea el título completo cuando ya se usó el título corto (y viceversa)
      const collisionFromShort = validateAnswerLocally(
        'Re:ZERO -Starting Life in Another World',
        q!,
        [
          {
            level: 1,
            rawInput: 'Re:Zero',
            canonicalName: 'Re:Zero',
            canonicalId: 're-zero',
            aliases: ['Re Zero'],
          },
        ]
      );
      expect(collisionFromShort?.isValid).toBe(false);
      expect(collisionFromShort?.alreadyUsed).toBe(true);
    }

    // Variantes tipográficas coherentes
    const dbzPool = getThematicQuestionPool('dragon-ball');
    const ginyuQ = dbzPool.find((q) =>
      q.knownAnswers.some((ka) => ka.canonicalId === 'capitan-ginyu')
    )!;
    expect(validateAnswerLocally('Capitan Ginyu', ginyuQ, [])?.canonicalId).toBe('capitan-ginyu');
    expect(validateAnswerLocally('Capitán Ginyu', ginyuQ, [])?.canonicalId).toBe('capitan-ginyu');

    const frierenPool = getThematicQuestionPool('frieren');
    const ubelQ = frierenPool.find((q) =>
      q.knownAnswers.some((ka) => ka.canonicalId === 'ubel')
    )!;
    expect(validateAnswerLocally('Ubel', ubelQ, [])?.canonicalId).toBe('ubel');
    expect(validateAnswerLocally('Übel', ubelQ, [])?.canonicalId).toBe('ubel');

    // Entidades distintas con prefijos compartidos siguen separadas
    expect(slugifyCanonicalId('Akira')).not.toBe(slugifyCanonicalId('Akira Toriyama'));
    expect(slugifyCanonicalId('Karin')).not.toBe(slugifyCanonicalId('Karin Kurosaki'));
    expect(slugifyCanonicalId('Trunks')).not.toBe(slugifyCanonicalId('Trunks del Futuro'));
    expect(slugifyCanonicalId('One Piece')).not.toBe(slugifyCanonicalId('One Piece Film: Red'));
  });

  it('4. M2-C: detecta colisión determinista de Re:ZERO en preguntas en vivo sin aliases y respeta Trunks por contexto', () => {
    // Simula pregunta generada en vivo por Gemini (sin Re:Zero en knownAnswers y sin aliases en usedAnswers)
    const usedShort = [
      {
        level: 8,
        rawInput: 'Re:Zero',
        canonicalName: 'Re:Zero',
        canonicalId: 're-zero',
        aliases: [],
      },
    ];
    expect(
      findUsedCollision('Re:ZERO -Starting Life in Another World', usedShort)?.canonicalId
    ).toBe('re-zero');
    expect(
      findUsedCollision('Re:Zero kara Hajimeru Isekai Seikatsu', usedShort)?.canonicalId
    ).toBe('re-zero');

    // Dirección inversa: usado el título largo en vivo -> bloquea el título corto
    const usedLong = [
      {
        level: 8,
        rawInput: 'Re:ZERO -Starting Life in Another World',
        canonicalName: 'Re:ZERO -Starting Life in Another World',
        canonicalId: 're-zero-starting-life-in-another-world',
        aliases: [],
      },
    ];
    expect(findUsedCollision('Re:Zero', usedLong)?.canonicalId).toBe(
      're-zero-starting-life-in-another-world'
    );

    // Trunks vs Trunks del Futuro: resolución contextual sin fusión global
    const dbPool = getThematicQuestionPool('dragon-ball');
    const mafubaQ = dbPool.find((q) => q.id === 'dragon-ball-inf-db-4')!;
    expect(validateAnswerLocally('Trunks del Futuro', mafubaQ, [])?.canonicalId).toBe(
      'trunks-del-futuro'
    );
    // Sin fusión global en findUsedCollision si otra pregunta distingue kid Trunks vs Trunks del Futuro
    const usedKidTrunks = [
      {
        level: 3,
        rawInput: 'Trunks',
        canonicalName: 'Trunks',
        canonicalId: 'trunks',
        aliases: [],
      },
    ];
    expect(
      findUsedCollision('Trunks del Futuro', usedKidTrunks, 'trunks-del-futuro', 'Trunks del Futuro')
    ).toBeNull();
  });
});
