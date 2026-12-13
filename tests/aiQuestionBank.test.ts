import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types.ts';
import {
  AiQuestionBankIndex,
  AiQuestionBankService,
} from '../src/server/aiQuestionBankService.ts';
import { buildStableQuestionKey } from '../src/server/answerLearningService.ts';
import {
  AiQuestionBankRepository,
  type SaveAiQuestionCandidateInput,
} from '../src/server/db/aiQuestionBankRepository.ts';
import { QuestionAnalyticsRepository } from '../src/server/db/questionAnalyticsRepository.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { generateInfiniteNextQuestionsWithAI } from '../src/server/geminiService.ts';
import { QuestionAnalyticsService } from '../src/server/questionAnalyticsService.ts';
import { VersusInfiniteQuestionQueue } from '../src/server/versusQuestionProvider.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function makeValidCandidateInput(
  overrides: Partial<SaveAiQuestionCandidateInput> = {}
): SaveAiQuestionCandidateInput {
  return {
    topicId: 'naruto',
    prompt: 'Nombra un miembro del trío original de Sannin entrenado por Hiruzen Sarutobi.',
    difficultyTag: 'dificil',
    minFloor: 8,
    mostObviousAnswer: 'Jiraiya',
    mostObviousCanonicalId: 'jiraiya',
    knownAnswers: [
      { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: ['Ero-Sennin'] },
      { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: ['Quinta Hokage'] },
      { canonicalId: 'orochimaru', canonicalName: 'Orochimaru', aliases: [] },
    ],
    canonEvidence: {
      Jiraiya: 'Uno de los tres Sannin legendarios.',
      Tsunade: 'Uno de los tres Sannin legendarios.',
      Orochimaru: 'Uno de los tres Sannin legendarios.',
    },
    thematicTags: ['sannin', 'konoha'],
    referenceNotes: 'Los tres Sannin originales del Equipo Hiruzen.',
    modelGenerator: 'gemini-4-hydrogen',
    modelAuditor: 'gemini-4-hydrogen',
    auditSummary: 'Pregunta cerrada de 3 entidades verificadas.',
    ...overrides,
  };
}

describe('T4.4 — Banco inteligente de preguntas generadas por IA', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('1, 4 y 5. Guarda candidatas válidas y rechaza duplicados exactos y conceptuales', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new AiQuestionBankRepository(db);
    const first = await repo.saveCandidateQuestion(makeValidCandidateInput());
    expect(first.inserted).toBe(true);

    // Exact duplicate (whitespace/case variation)
    const exactDup = await repo.saveCandidateQuestion(
      makeValidCandidateInput({
        prompt: '  nombra un miembro del trio original de sannin entrenado por hiruzen sarutobi! ',
      })
    );
    expect(exactDup.inserted).toBe(false);
    expect(exactDup.reason).toBe('EXACT_DUPLICATE');

    // Conceptual duplicate (different wording, identical answer set)
    const conceptualDup = await repo.saveCandidateQuestion(
      makeValidCandidateInput({
        prompt: 'Menciona uno de los tres Sannin legendarios discípulos del Tercer Hokage.',
      })
    );
    expect(conceptualDup.inserted).toBe(false);
    expect(conceptualDup.reason).toBe('CONCEPTUAL_DUPLICATE');

    const rows = await repo.listBankQuestions({ topicId: 'naruto' });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('candidate');
  });

  it('2 y 3. Preguntas rechazadas estructuralmente o por auditoría no se persisten', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new AiQuestionBankRepository(db);
    const service = new AiQuestionBankService(repo, { autoStartTimer: false });

    // Without API key / when Gemini fails or rejects, generateInfiniteNextQuestionsWithAI falls back
    // locally and NEVER invokes onPersistAiQuestionCandidate
    let persistedCalls = 0;
    const res = await generateInfiniteNextQuestionsWithAI({
      topicId: 'naruto',
      startLevel: 8,
      count: 2,
      usedAnswers: [],
      onPersistAiQuestionCandidate: (c) => {
        persistedCalls += 1;
        service.enqueueCandidate(c);
      },
    });
    expect(res.questions.length).toBe(2);
    expect(persistedCalls).toBe(0);
    await service.flushOnce();
    expect(await repo.listBankQuestions({ topicId: 'naruto' })).toHaveLength(0);
  });

  it('6, 7 y 8. Promueve candidatas a aprobadas al cumplir umbrales y no rechaza preguntas difíciles por tasa de errores', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const bankRepo = new AiQuestionBankRepository(db, {
      minVerifiedExposuresForApproval: 20,
      minDistinctMatchesForApproval: 5,
    });
    const analyticsRepo = new QuestionAnalyticsRepository(db);
    const analyticsService = new QuestionAnalyticsService(analyticsRepo, {
      autoStartTimer: false,
    });

    const input = makeValidCandidateInput();
    const saved = await bankRepo.saveCandidateQuestion(input);
    expect(saved.inserted).toBe(true);

    const qKey = buildStableQuestionKey(input.topicId, input.prompt);
    const questionForAnalytics: TowerQuestion = {
      id: `naruto-inf-bank-8-${saved.id!.slice(0, 8)}`,
      level: 8,
      topicId: input.topicId,
      topicName: 'Naruto',
      difficulty: 'Muy difícil',
      prompt: input.prompt,
      mostObviousAnswer: input.mostObviousAnswer,
      mostObviousCanonicalId: input.mostObviousCanonicalId,
      obviousAnswers: ['Jiraiya', 'Tsunade', 'Orochimaru'],
      knownAnswers: input.knownAnswers,
      referenceNotes: input.referenceNotes,
    };

    // Simulate 20 verified player exposures with HIGH failure rate (18 wrong/failed, 2 solved)
    // Hard questions must STILL promote and never be auto-rejected just for being difficult!
    for (let i = 0; i < 20; i += 1) {
      analyticsService.recordPlayerQuestion({
        eventId: `t44-exp-${i}`,
        question: questionForAnalytics,
        floor: 8,
        questionOrigin: 'ai_bank',
        trustLevel: 'server_verified',
        resolution: i < 2 ? 'solved' : 'failed',
        attempts: i < 2 ? 1 : 2,
        solveTimeMs: i < 2 ? 9000 : null,
        canonicalId: i < 2 ? 'tsunade' : null,
      });
    }
    await analyticsService.flushOnce();

    // 4 matches -> still candidate
    for (let m = 0; m < 4; m += 1) {
      const outcome = await bankRepo.recordUsageAndEvaluatePromotion({
        topicId: 'naruto',
        questionKey: qKey,
        verifiedMatchObserved: true,
      });
      expect(outcome?.status).toBe('candidate');
      expect(outcome?.promoted).toBe(false);
    }

    // 5th distinct verified match + 20 verified exposures -> promoted to approved!
    const promoted = await bankRepo.recordUsageAndEvaluatePromotion({
      topicId: 'naruto',
      questionKey: qKey,
      verifiedMatchObserved: true,
    });
    expect(promoted?.status).toBe('approved');
    expect(promoted?.promoted).toBe(true);
  });

  it('9, 11, 12, 13, 14 y 16. Recupera desde caché, valida compatibilidad con usedAnswers/piso, evita repetir y respeta retiro', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new AiQuestionBankRepository(db);
    const saved = await repo.saveCandidateQuestion(
      makeValidCandidateInput({ minFloor: 8 })
    );
    await repo.updateQuestionStatus(saved.id!, 'approved');

    const index = new AiQuestionBankIndex(repo, { autoStartTimer: false });
    await index.refreshNow();
    expect(index.getStats().questionCount).toBe(1);

    // Compatible on Floor 8 with 0 used answers (3 unused <= max 3)
    const okPick = await generateInfiniteNextQuestionsWithAI({
      topicId: 'naruto',
      startLevel: 8,
      count: 1,
      usedAnswers: [],
      aiQuestionBankIndex: index,
    });
    expect(okPick.source).toBe('gemini');
    expect(okPick.questions[0].id).toContain('-inf-bank-8-');

    // Incompatible with Floor 16 (3 unused exceeds max 1 for Sudden Death / Floor 16+)
    const floor16Pick = index.selectCompatibleQuestion({
      topicId: 'naruto',
      targetLevel: 16,
      usedAnswers: [],
      askedQuestions: [],
    });
    expect(floor16Pick).toBeNull();

    // Incompatible with usedAnswers when ALL 3 canonical answers were already used (0 unused)
    const allUsed: UsedAnswerRecord[] = [
      { level: 1, canonicalId: 'jiraiya', canonicalName: 'Jiraiya', rawInput: 'Jiraiya', aliases: [] },
      { level: 2, canonicalId: 'tsunade', canonicalName: 'Tsunade', rawInput: 'Tsunade', aliases: [] },
      { level: 3, canonicalId: 'orochimaru', canonicalName: 'Orochimaru', rawInput: 'Orochimaru', aliases: [] },
    ];
    const exhaustedPick = index.selectCompatibleQuestion({
      topicId: 'naruto',
      targetLevel: 8,
      usedAnswers: allUsed,
      askedQuestions: [],
    });
    expect(exhaustedPick).toBeNull();

    // Never repeats within the same match
    const repeatPick = index.selectCompatibleQuestion({
      topicId: 'naruto',
      targetLevel: 8,
      usedAnswers: [],
      askedQuestions: [okPick.questions[0]],
    });
    expect(repeatPick).toBeNull();

    // Retired question disappears after refresh
    await repo.updateQuestionStatus(saved.id!, 'retired');
    await index.refreshNow();
    expect(index.getStats().questionCount).toBe(0);
  });

  it('10 y 11-compat. Tolera PostgreSQL no disponible y tabla 008 inexistente (42P01)', async () => {
    const disabledIndex = new AiQuestionBankIndex(
      new AiQuestionBankRepository(new DisabledDatabase()),
      { autoStartTimer: false }
    );
    await expect(disabledIndex.refreshNow()).resolves.toBeUndefined();

    const pg = new PGlite();
    const emptyDb = new PgliteTestDatabase(pg);
    cleanups.push(() => emptyDb.close());
    await emptyDb.query(`CREATE TABLE IF NOT EXISTS dummy (id INT PRIMARY KEY)`);

    const missingIndex = new AiQuestionBankIndex(
      new AiQuestionBankRepository(emptyDb),
      { autoStartTimer: false }
    );
    await expect(missingIndex.refreshNow()).resolves.toBeUndefined();
    expect(missingIndex.getStats().missingTableDetected).toBe(true);
  });

  it('15. Sincronización determinista en Versus Online (VersusInfiniteQuestionQueue)', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new AiQuestionBankRepository(db);
    const saved = await repo.saveCandidateQuestion(makeValidCandidateInput({ minFloor: 8 }));
    await repo.updateQuestionStatus(saved.id!, 'approved');

    const index = new AiQuestionBankIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const q1 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      aiQuestionBankIndex: index,
    });
    const q2 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      aiQuestionBankIndex: index,
    });

    const roundA = q1.getQuestionForRound({
      floor: 8,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedPromptsInMatch: [],
    });
    const roundB = q2.getQuestionForRound({
      floor: 8,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedPromptsInMatch: [],
    });

    expect(roundA.question.prompt).toBe(roundB.question.prompt);
    expect(roundA.question.id).toContain('-inf-bank-8-');
  });

  it('Benchmark controlado: mide cuántas generaciones de Gemini se evitan con banco persistente', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new AiQuestionBankRepository(db);
    const s1 = await repo.saveCandidateQuestion(makeValidCandidateInput({ minFloor: 8 }));
    const s2 = await repo.saveCandidateQuestion(
      makeValidCandidateInput({
        prompt: 'Nombra un usuario del Mangekyo Sharingan original del clan Uchiha en la serie.',
        minFloor: 9,
        mostObviousAnswer: 'Itachi Uchiha',
        mostObviousCanonicalId: 'itachi-uchiha',
        knownAnswers: [
          { canonicalId: 'itachi-uchiha', canonicalName: 'Itachi Uchiha', aliases: ['Itachi'] },
          { canonicalId: 'shisui-uchiha', canonicalName: 'Shisui Uchiha', aliases: ['Shisui'] },
          { canonicalId: 'madara-uchiha', canonicalName: 'Madara Uchiha', aliases: ['Madara'] },
        ],
      })
    );
    await repo.updateQuestionStatus(s1.id!, 'approved');
    await repo.updateQuestionStatus(s2.id!, 'approved');

    const index = new AiQuestionBankIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    let geminiCallsAvoided = 0;
    const res = await generateInfiniteNextQuestionsWithAI({
      topicId: 'naruto',
      startLevel: 8,
      count: 2,
      usedAnswers: [],
      aiQuestionBankIndex: index,
      onAiBankQuestionServed: () => {
        geminiCallsAvoided += 1;
      },
    });

    expect(res.questions).toHaveLength(2);
    expect(geminiCallsAvoided).toBe(2);

    // Fix 2 check: passing previously served ai_bank prompt in askedPrompts prevents re-serving it
    const secondCall = await generateInfiniteNextQuestionsWithAI({
      topicId: 'naruto',
      startLevel: 8,
      count: 1,
      usedAnswers: [],
      askedPrompts: [res.questions[0].prompt],
      aiQuestionBankIndex: index,
    });
    expect(secondCall.questions).toHaveLength(1);
    expect(secondCall.questions[0].prompt).not.toBe(res.questions[0].prompt);
  });
});
