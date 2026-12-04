import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types';

const { generateContentMock, listModelsMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
  listModelsMock: vi.fn(),
}));

vi.mock('@google/genai', () => {
  class MockGoogleGenAI {
    public models = {
      generateContent: generateContentMock,
      list: listModelsMock,
    };
  }
  return {
    GoogleGenAI: MockGoogleGenAI,
    ThinkingLevel: {
      MINIMAL: 'MINIMAL',
      LOW: 'LOW',
    },
    Type: {
      OBJECT: 'OBJECT',
      STRING: 'STRING',
      BOOLEAN: 'BOOLEAN',
      NUMBER: 'NUMBER',
      ARRAY: 'ARRAY',
    },
  };
});

import {
  getGeminiHealthDiagnostics,
  probeGeminiValidatorLive,
  resetGeminiRuntimeStateForTests,
  validateAnswerWithAI,
} from '../src/server/geminiService';

function makeWsjQuestion(): TowerQuestion {
  return {
    id: 'q-wsj-mocked',
    level: 2,
    topicId: 'shonen',
    topicName: 'Shōnen',
    difficulty: 'Fácil',
    prompt: 'Menciona un anime publicado originalmente en la revista Weekly Shōnen Jump.',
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

describe('Área H (End-to-End Mockeado) — validateAnswerWithAI y probeGeminiValidatorLive', () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'AIzaSyMockedValidKeyForUnitTestsOnly0001';
    resetGeminiRuntimeStateForTests();
    generateContentMock.mockReset();
    listModelsMock.mockReset();
    listModelsMock.mockResolvedValue({ page: [] });
  });

  afterEach(() => {
    resetGeminiRuntimeStateForTests();
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
  });

  it('acepta respuestas válidas de Gemini, fija el modelo y usa caché en llamadas repetidas', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        isValid: true,
        canonicalAnswer: 'Undead Unluck',
        confidence: 0.94,
        reason: 'Publicado originalmente en Weekly Shōnen Jump.',
      }),
    });

    const question = makeWsjQuestion();
    const first = await validateAnswerWithAI({
      userAnswer: 'Undead Unluck',
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });

    expect(first.isValid).toBe(true);
    expect(first.canonicalAnswer).toBe('Undead Unluck');
    expect(first.source).toBe('gemini');
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    expect(getGeminiHealthDiagnostics().pinnedModel).toBeTruthy();

    // Segunda consulta idéntica se sirve desde caché sin gastar otra llamada
    const second = await validateAnswerWithAI({
      userAnswer: '  undead unluck ',
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });
    expect(second.isValid).toBe(true);
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('rechaza respuestas incorrectas en una sola llamada y detecta duplicados devueltos por IA', async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        isValid: false,
        canonicalAnswer: 'Sword Art Online',
        confidence: 0.96,
        reason: 'Sword Art Online es una novela ligera de Dengeki Bunko, no de Weekly Shōnen Jump.',
      }),
    });

    const question = makeWsjQuestion();
    const rejected = await validateAnswerWithAI({
      userAnswer: 'sword art online',
      question,
      usedAnswers: [],
      confidenceThreshold: 0.72,
    });

    expect(rejected.isValid).toBe(false);
    expect(rejected.source).toBe('gemini');
    expect(rejected.connectionError).toBeUndefined();
    expect(generateContentMock).toHaveBeenCalledTimes(1);

    // Si la IA normaliza a una entidad ya usada, se bloquea como duplicado
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        isValid: true,
        canonicalAnswer: 'YuYu Hakusho',
        confidence: 0.95,
        reason: 'Válida.',
      }),
    });

    const used: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'yuyu-hakusho',
        canonicalName: 'YuYu Hakusho',
        rawInput: 'YuYu Hakusho',
        aliases: [],
      },
    ];
    const duplicateViaAi = await validateAnswerWithAI({
      userAnswer: 'Ghost Fighter',
      question,
      usedAnswers: used,
      confidenceThreshold: 0.72,
    });
    expect(duplicateViaAi.isValid).toBe(false);
    expect(duplicateViaAi.alreadyUsed).toBe(true);
  });

  it('maneja respuestas JSON inesperadas, sobrecarga 503 y sonda /api/health?probe=1 con caché de 30s', async () => {
    const question = makeWsjQuestion();

    // Respuesta corrupta no-JSON en todos los modelos -> connectionError: true
    generateContentMock.mockResolvedValue({ text: '<html>502 Bad Gateway</html>' });
    const badJsonResult = await validateAnswerWithAI({
      userAnswer: 'Hikaru no Go',
      question,
      usedAnswers: [],
    });
    expect(badJsonResult.isValid).toBe(false);
    expect(badJsonResult.connectionError).toBe(true);

    // Error 429 RPM -> mensaje específico de límite gratuito sin crashear
    resetGeminiRuntimeStateForTests();
    generateContentMock.mockRejectedValue(
      new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for requests per minute')
    );
    const rateLimited = await validateAnswerWithAI({
      userAnswer: 'D.Gray-man',
      question,
      usedAnswers: [],
    });
    expect(rateLimited.isValid).toBe(false);
    expect(rateLimited.connectionError).toBe(true);
    expect(rateLimited.reason.toLowerCase()).toContain('límite');

    // Sonda en vivo exitosa y cacheada durante 30s
    resetGeminiRuntimeStateForTests();
    generateContentMock.mockResolvedValue({ text: '{"ok":true}' });
    const probe1 = await probeGeminiValidatorLive();
    expect(probe1.ok).toBe(true);
    expect(probe1.cached).toBeUndefined();

    const probe2 = await probeGeminiValidatorLive();
    expect(probe2.ok).toBe(true);
    expect(probe2.cached).toBe(true);
  });
});
