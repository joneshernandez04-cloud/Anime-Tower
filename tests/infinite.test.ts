import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeAnswerHistory,
  pruneAndValidateCandidateAnswers,
  validateInfinitePromptQuality,
} from '../src/game/infiniteEngine';
import {
  buildInfiniteLocalFallbackQuestion,
  buildInfiniteSeedQuestions,
  selectPredictiveFloor7Question,
} from '../src/game/questionBank';
import { INFINITE_SEED_FLOORS, LOCAL_BANK_MAX_FLOOR } from '../src/game/scoring';
import {
  fetchInfiniteNextQuestions,
  resetApiNetworkStateForTests,
  validatePlayerAnswer,
} from '../src/services/api';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types';

describe('Área E — Modo Infinito, transición Local -> IA y manejo de fallos', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetApiNetworkStateForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetApiNetworkStateForTests();
    vi.restoreAllMocks();
  });

  it('siembra 6 pisos locales y resuelve el Piso 7 predictivo sin consumir llamadas de IA', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { seedQuestions: seeds } = buildInfiniteSeedQuestions('one-piece');
    expect(seeds).toHaveLength(INFINITE_SEED_FLOORS);

    const used: UsedAnswerRecord[] = seeds.map((q, idx) => ({
      level: idx + 1,
      canonicalId: q.knownAnswers[0].canonicalId,
      canonicalName: q.knownAnswers[0].canonicalName,
      rawInput: q.knownAnswers[0].canonicalName,
      aliases: q.knownAnswers[0].aliases,
    }));

    const floor7Batch = await fetchInfiniteNextQuestions({
      topicId: 'one-piece',
      startLevel: LOCAL_BANK_MAX_FLOOR,
      count: 1,
      usedAnswers: used,
      askedPrompts: seeds.map((q) => q.prompt),
      alreadyTargetedIds: [],
      useAiGeneration: true,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(floor7Batch.source).toBe('local');
    expect(floor7Batch.questions).toHaveLength(1);
    expect(floor7Batch.questions[0].level).toBe(7);

    const directFloor7 = selectPredictiveFloor7Question({
      topicId: 'one-piece',
      usedAnswers: used,
      askedPrompts: seeds.map((q) => q.prompt),
    });
    expect(directFloor7.level).toBe(7);
    expect(directFloor7.knownAnswers.length).toBeGreaterThan(0);
  });

  it('transiciona a /api/questions/infinite-next a partir del Piso 8 y usa la respuesta válida de IA', async () => {
    const aiQuestion: TowerQuestion = {
      id: 'ai-floor-8',
      level: 8,
      topicId: 'naruto',
      topicName: 'Naruto',
      difficulty: 'Muy difícil',
      prompt: 'Nombra un miembro de Akatsuki que haya sido compañero directo de Kakuzu.',
      mostObviousAnswer: 'Hidan',
      mostObviousCanonicalId: 'hidan',
      obviousAnswers: ['Hidan'],
      referenceNotes: '',
      knownAnswers: [{ canonicalId: 'hidan', canonicalName: 'Hidan', aliases: [] }],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ questions: [aiQuestion], source: 'gemini' }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await fetchInfiniteNextQuestions({
      topicId: 'naruto',
      startLevel: 8,
      count: 1,
      usedAnswers: [],
      askedPrompts: [],
      alreadyTargetedIds: [],
      useAiGeneration: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.source).toBe('gemini');
    expect(result.questions[0].id).toBe('ai-floor-8');
  });

  it('activa respaldo local si la IA devuelve un lote vacío o falla la conexión', async () => {
    // Caso 1: IA devuelve lista vacía
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ questions: [], source: 'gemini' }),
    }) as unknown as typeof fetch;

    const fromEmpty = await fetchInfiniteNextQuestions({
      topicId: 'dragon-ball',
      startLevel: 8,
      count: 2,
      usedAnswers: [],
      askedPrompts: [],
      alreadyTargetedIds: [],
      useAiGeneration: true,
    });

    expect(fromEmpty.source).toBe('local');
    expect(fromEmpty.questions).toHaveLength(2);
    expect(fromEmpty.questions[0].level).toBe(8);
    expect(fromEmpty.questions[1].level).toBe(9);

    // Caso 2: Error de red (fetch rechazado)
    resetApiNetworkStateForTests();
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch;

    const fromNetworkError = await fetchInfiniteNextQuestions({
      topicId: 'dragon-ball',
      startLevel: 10,
      count: 2,
      usedAnswers: [],
      askedPrompts: [],
      alreadyTargetedIds: [],
      useAiGeneration: true,
    });

    expect(fromNetworkError.source).toBe('local');
    expect(fromNetworkError.questions).toHaveLength(2);
    expect(fromNetworkError.questions[0].level).toBe(10);
  });

  it('maneja respuestas incorrectas y errores de conexión en validatePlayerAnswer sin penalización', async () => {
    const question = buildInfiniteLocalFallbackQuestion({
      topicId: 'naruto',
      targetLevel: 8,
      usedAnswers: [],
      askedPrompts: [],
    });

    // Respuesta conocida local responde sin tocar fetch
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const localHit = await validatePlayerAnswer({
      userAnswer: question.knownAnswers[0].canonicalName,
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });
    expect(localHit.isValid).toBe(true);
    expect(localHit.source).toBe('local');
    expect(fetchMock).not.toHaveBeenCalled();

    // Respuesta desconocida con respuesta incorrecta del backend
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: 0.92,
        reason: 'No corresponde a la consigna.',
        alreadyUsed: false,
        source: 'gemini',
      }),
    }) as unknown as typeof fetch;

    const rejected = await validatePlayerAnswer({
      userAnswer: 'Respuesta completamente inventada XYZ',
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });
    expect(rejected.isValid).toBe(false);
    expect(rejected.connectionError).toBeUndefined();

    // Error de red devuelve connectionError: true
    globalThis.fetch = vi
      .fn()
      .mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;

    const connErr = await validatePlayerAnswer({
      userAnswer: 'Otra respuesta externa ABC',
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });
    expect(connErr.isValid).toBe(false);
    expect(connErr.connectionError).toBe(true);
  });

  it('rechaza prompts numéricos/genéricos y depura respuestas alucinadas en la auditoría factual', () => {
    expect(
      validateInfinitePromptQuality(
        '¿Cuántos episodios tiene Naruto Shippuden?',
        []
      ).ok
    ).toBe(false);

    expect(
      validateInfinitePromptQuality(
        'Menciona un personaje de Naruto.',
        [],
        8
      ).ok
    ).toBe(false);

    expect(
      validateInfinitePromptQuality(
        'Nombra un miembro del Equipo Asuma entrenado directamente por Asuma Sarutobi.',
        [],
        8
      ).ok
    ).toBe(true);

    const history = analyzeAnswerHistory({
      topicId: 'naruto',
      targetFloor: 8,
      usedAnswers: [
        {
          level: 1,
          canonicalId: 'naruto-uzumaki',
          canonicalName: 'Naruto Uzumaki',
          rawInput: 'Naruto',
          aliases: ['Naruto'],
        },
      ],
      askedPrompts: [],
    });
    expect(history.spentEntities.some((e) => e.canonicalId === 'naruto-uzumaki')).toBe(true);

    const audited = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra un miembro del Equipo Asuma entrenado directamente por Asuma Sarutobi.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'shikamaru', canonicalName: 'Shikamaru Nara', aliases: ['Shikamaru'] },
        { canonicalId: 'ino', canonicalName: 'Ino Yamanaka', aliases: ['Ino'] },
        { canonicalId: 'choji', canonicalName: 'Choji Akimichi', aliases: ['Choji'] },
        { canonicalId: 'hallucinated', canonicalName: 'Personaje Inventado', aliases: [] },
      ],
      rawMostObviousAnswer: 'Shikamaru Nara',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        auditSummary: 'Escuadrón 10 validado',
        candidateVerdicts: [
          { canonicalName: 'Shikamaru Nara', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Escuadrón 10' },
          { canonicalName: 'Ino Yamanaka', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Escuadrón 10' },
          { canonicalName: 'Choji Akimichi', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Escuadrón 10' },
          { canonicalName: 'Personaje Inventado', satisfiesLiterally: false, confidence: 0.99, canonReason: 'No existe en el canon' },
        ],
      },
      usedAnswers: [
        {
          level: 1,
          canonicalId: 'shikamaru',
          canonicalName: 'Shikamaru Nara',
          rawInput: 'Shikamaru',
          aliases: ['Shikamaru'],
        },
      ],
    });

    expect(audited.ok).toBe(true);
    expect(audited.unusedEscapeCount).toBe(2);
    expect(audited.verifiedAnswers.map((a) => a.canonicalId)).not.toContain('hallucinated');
  });
});
