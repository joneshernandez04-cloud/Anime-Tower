import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildThinkingConfigForModel,
  classifyGeminiError,
  extractJsonObjectText,
  generateInfiniteNextQuestionsWithAI,
  getGeminiHealthDiagnostics,
  probeGeminiValidatorLive,
  rankDiscoveredGeminiModels,
  resetGeminiRuntimeStateForTests,
  runAcrossModels,
  sanitizeErrorSummary,
  validateAnswerWithAI,
} from '../src/server/geminiService';
import type { TowerQuestion } from '../src/game/types';

function makeQuestion(): TowerQuestion {
  return {
    id: 'q-gemini-test',
    level: 2,
    topicId: 'shonen',
    topicName: 'Shōnen',
    difficulty: 'Fácil',
    prompt: 'Menciona un anime publicado originalmente en Weekly Shōnen Jump.',
    mostObviousAnswer: 'Naruto',
    mostObviousCanonicalId: 'naruto',
    obviousAnswers: ['Naruto', 'One Piece'],
    referenceNotes: '',
    knownAnswers: [
      { canonicalId: 'naruto', canonicalName: 'Naruto', aliases: ['Naruto Shippuden'] },
      { canonicalId: 'one-piece', canonicalName: 'One Piece', aliases: [] },
    ],
  };
}

describe('Área H — Integración con Gemini (mocks y sin llamadas reales)', () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalOverrideModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    resetGeminiRuntimeStateForTests();
  });

  afterEach(() => {
    resetGeminiRuntimeStateForTests();
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    if (originalOverrideModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalOverrideModel;
    }
  });

  it('clasifica errores de cuota, autenticación, timeout, JSON inválido y red, redactando secretos', () => {
    const redacted = sanitizeErrorSummary(
      'Failed https://example.com?key=AIzaSySecretKey123456789012345 with Bearer secret.jwt.token'
    );
    expect(redacted).not.toContain('AIzaSySecretKey123456789012345');
    expect(redacted).not.toContain('secret.jwt.token');
    expect(redacted).toContain('[REDACTED]');

    expect(
      classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED: free_tier_requests, limit: 0')).code
    ).toBe('429_LIMIT_ZERO');
    expect(
      classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED: requests per minute')).code
    ).toBe('429_RATE_LIMIT');
    expect(
      classifyGeminiError(new Error('404 NOT_FOUND: models/gemini-x is not found')).code
    ).toBe('404_NOT_FOUND');
    expect(
      classifyGeminiError(new Error('403 PERMISSION_DENIED: API_KEY_INVALID')).code
    ).toBe('403_AUTH');
    expect(
      classifyGeminiError(new Error('503 UNAVAILABLE: overloaded')).code
    ).toBe('503_OVERLOADED');
    expect(
      classifyGeminiError(new Error('TIMEOUT (9500ms) on gemini-2.5-flash-lite')).code
    ).toBe('TIMEOUT');
    expect(
      classifyGeminiError(new Error('JSON_PARSE: Unexpected token <')).code
    ).toBe('JSON_PARSE');
    expect(
      classifyGeminiError(new Error('400 INVALID_ARGUMENT: bad config')).code
    ).toBe('400_BAD_REQUEST');
    expect(
      classifyGeminiError(new Error('ECONNRESET socket hang up')).code
    ).toBe('NETWORK');
  });

  it('extrae JSON rodeado de bloques markdown, rankea modelos estables y filtra obsoletos', () => {
    expect(extractJsonObjectText('```json\n{"ok":true}\n```')).toBe('{"ok":true}');
    expect(extractJsonObjectText('Respuesta: {"isValid":false} fin')).toBe('{"isValid":false}');

    const ranked = rankDiscoveredGeminiModels([
      'models/gemini-1.5-flash',
      'models/gemini-2.0-flash',
      'models/gemini-2.5-flash-tts',
      'models/gemini-2.5-pro',
      'models/gemini-2.5-flash',
      'models/gemini-2.5-flash-lite',
      'models/gemini-2.5-flash-lite-preview-06-17',
      'models/gemini-3.1-flash-lite-preview',
    ]);
    expect(ranked).toEqual([
      'gemini-2.5-flash-lite',
      'gemini-2.5-flash',
      'gemini-3.1-flash-lite-preview',
      'gemini-2.5-pro',
    ]);

    expect(buildThinkingConfigForModel('gemini-3.1-flash-lite', 'minimal')).toBeDefined();
    expect(buildThinkingConfigForModel('gemini-2.5-flash-lite', 'minimal')).toBeUndefined();
  });

  it('fija el primer modelo funcional, pone en cuarentena 404/limit:0 y ejecuta 1 sola llamada posterior', async () => {
    const firstCalls: string[] = [];
    const first = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
      async (model) => {
        firstCalls.push(model);
        if (model === 'gemini-3.1-flash-lite') {
          throw new Error('404 NOT_FOUND');
        }
        if (model === 'gemini-4-hydrogen') {
          throw new Error('429 RESOURCE_EXHAUSTED limit: 0');
        }
        return { ok: true, model };
      },
      {
        discoverModels: async () => ['models/gemini-2.5-flash-lite', 'models/gemini-2.5-flash'],
      }
    );

    expect(first.model).toBe('gemini-2.5-flash-lite');
    expect(firstCalls).toEqual([
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
      'gemini-2.5-flash-lite',
    ]);

    const diag = getGeminiHealthDiagnostics();
    expect(diag.pinnedModel).toBe('gemini-2.5-flash-lite');
    expect(diag.quarantinedModels).toContain('gemini-3.1-flash-lite');
    expect(diag.quarantinedModels).toContain('gemini-4-hydrogen');

    const secondCalls: string[] = [];
    const second = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
      async (model) => {
        secondCalls.push(model);
        return { ok: true, model };
      }
    );
    expect(second.model).toBe('gemini-2.5-flash-lite');
    expect(secondCalls).toEqual(['gemini-2.5-flash-lite']);
  });

  it('reintenta 400 sin thinkingConfig, conmuta en JSON_PARSE/TIMEOUT y aborta inmediatamente en 403_AUTH', async () => {
    // 400 -> retry once with disableThinking: true
    const flags: boolean[] = [];
    const recovered400 = await runAcrossModels(['gemini-3.1-flash-lite'], async (_m, ctx) => {
      flags.push(ctx.disableThinking);
      if (!ctx.disableThinking) {
        throw new Error('400 INVALID_ARGUMENT');
      }
      return 'ok';
    });
    expect(recovered400).toBe('ok');
    expect(flags).toEqual([false, true]);

    // Timeout on first model -> fallback to second model
    resetGeminiRuntimeStateForTests();
    const timeoutRecovered = await runAcrossModels(
      ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'],
      async (model) => {
        if (model === 'gemini-3.1-flash-lite') {
          await new Promise((r) => setTimeout(r, 80));
        }
        return model;
      },
      { timeoutMs: 25 }
    );
    expect(timeoutRecovered).toBe('gemini-2.5-flash-lite');

    // 403_AUTH aborts without calling second model
    resetGeminiRuntimeStateForTests();
    const authCalls: string[] = [];
    await expect(
      runAcrossModels(['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'], async (model) => {
        authCalls.push(model);
        throw new Error('403 API_KEY_INVALID');
      })
    ).rejects.toThrow(/API_KEY_INVALID/);
    expect(authCalls).toEqual(['gemini-3.1-flash-lite']);
  });

  it('opera con respaldo seguro cuando no existe GEMINI_API_KEY configurada', async () => {
    delete process.env.GEMINI_API_KEY;
    const question = makeQuestion();

    // Local fast-path sigue funcionando sin API key
    const localValid = await validateAnswerWithAI({
      userAnswer: 'Naruto',
      question,
      usedAnswers: [],
    });
    expect(localValid.isValid).toBe(true);
    expect(localValid.source).toBe('local');

    // Respuesta fuera del banco informa falta de clave sin crashear
    const unknownWithoutKey = await validateAnswerWithAI({
      userAnswer: 'YuYu Hakusho',
      question,
      usedAnswers: [],
    });
    expect(unknownWithoutKey.isValid).toBe(false);
    expect(unknownWithoutKey.source).toBe('local');
    expect(unknownWithoutKey.reason.length).toBeGreaterThan(10);

    // Generación infinita cae limpiamente al motor local
    const infiniteFallback = await generateInfiniteNextQuestionsWithAI({
      topicId: 'naruto',
      startLevel: 8,
      count: 2,
      usedAnswers: [],
      askedPrompts: [],
      alreadyTargetedIds: [],
      useAiGeneration: true,
    });
    expect(infiniteFallback.source).toBe('local');
    expect(infiniteFallback.questions).toHaveLength(2);

    // Sonda en vivo reporta 403_AUTH sin clave
    const probe = await probeGeminiValidatorLive();
    expect(probe.ok).toBe(false);
    expect(probe.errorCode).toBe('403_AUTH');
  });
});
