import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TowerQuestion } from '../src/game/types';
import {
  formatSafeError,
  redactSensitiveText,
  safeSecretEquals,
} from '../src/server/security/safeLogger';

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
    ThinkingLevel: { MINIMAL: 'MINIMAL', LOW: 'LOW', MEDIUM: 'MEDIUM' },
    Type: {
      OBJECT: 'OBJECT',
      STRING: 'STRING',
      BOOLEAN: 'BOOLEAN',
      NUMBER: 'NUMBER',
      INTEGER: 'INTEGER',
      ARRAY: 'ARRAY',
    },
  };
});

import {
  getActiveGeminiCallCount,
  probeGeminiValidatorLive,
  resetGeminiRuntimeStateForTests,
  setMaxConcurrentGeminiCallsForTests,
  validateAnswerWithAI,
} from '../src/server/geminiService';

function makeQuestion(): TowerQuestion {
  return {
    id: 'q-sec-1',
    level: 2,
    topicId: 'shonen',
    topicName: 'Shōnen',
    difficulty: 'Fácil',
    prompt: 'Menciona un anime publicado originalmente en Weekly Shōnen Jump.',
    mostObviousAnswer: 'Naruto',
    mostObviousCanonicalId: 'naruto',
    obviousAnswers: ['Naruto'],
    referenceNotes: '',
    knownAnswers: [
      { canonicalId: 'naruto', canonicalName: 'Naruto', aliases: [] },
    ],
  };
}

describe('Seguridad Gemini y Secretos — Redacción, Concurrencia, Deduplicación y Anti-Prompt-Injection', () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'AIzaSyFakeKeyForSecurityUnitTesting00001';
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

  it('redacta claves API, tokens Bearer, tokens de jugador y saltos de línea (log injection) y compara secretos en tiempo constante', () => {
    const raw =
      'Error en https://api.test?key=AIzaSyRealLookingSecretKey1234567890\n' +
      'Authorization: Bearer eyJhbGciOi.secret.sig ' +
      '{"playerToken":"0123456789abcdef0123456789abcdef"} ' +
      'x-health-probe-token: mi-secreto-123';

    const safe = redactSensitiveText(raw, 400);
    expect(safe).not.toContain('AIzaSyRealLookingSecretKey1234567890');
    expect(safe).not.toContain('eyJhbGciOi.secret.sig');
    expect(safe).not.toContain('0123456789abcdef0123456789abcdef');
    expect(safe).not.toContain('mi-secreto-123');
    expect(safe).not.toContain('\n');

    const formatted = formatSafeError(
      new Error('Failed with key=AIzaSyAnotherSecretKey99999999999999\r\nFAKE LOG LINE')
    );
    expect(formatted).not.toContain('AIzaSyAnotherSecretKey99999999999999');
    expect(formatted).not.toContain('\r');
    expect(formatted).not.toContain('\n');

    expect(safeSecretEquals('token-abc', 'token-abc')).toBe(true);
    expect(safeSecretEquals('token-abc', 'token-abd')).toBe(false);
    expect(safeSecretEquals('token-abc', 'short')).toBe(false);
    expect(safeSecretEquals('', '')).toBe(false);
  });

  it('verifica que GEMINI_API_KEY nunca aparezca en código cliente (src/App.tsx, src/game, src/services)', () => {
    const clientDirs = [
      path.resolve(process.cwd(), 'src/game'),
      path.resolve(process.cwd(), 'src/services'),
    ];
    const filesToCheck = [path.resolve(process.cwd(), 'src/App.tsx')];
    for (const dir of clientDirs) {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
          filesToCheck.push(path.join(dir, entry));
        }
      }
    }

    for (const file of filesToCheck) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('GEMINI_API_KEY');
      expect(content).not.toContain('VITE_GEMINI');
    }
  });

  it('deduplica llamadas simultáneas idénticas de validación y sonda en vivo para evitar abuso de cuota', async () => {
    let resolveCall!: (val: { text: string }) => void;
    generateContentMock.mockImplementationOnce(
      () =>
        new Promise<{ text: string }>((resolve) => {
          resolveCall = resolve;
        })
    );

    const question = makeQuestion();
    const batch = Array.from({ length: 5 }, () =>
      validateAnswerWithAI({
        userAnswer: 'Sakamoto Days',
        question,
        usedAnswers: [],
        confidenceThreshold: 0.72,
      })
    );

    resolveCall({
      text: JSON.stringify({
        isValid: true,
        canonicalAnswer: 'Sakamoto Days',
        confidence: 0.95,
        reason: 'Publicado en Weekly Shōnen Jump.',
        alreadyUsed: false,
      }),
    });

    const verdicts = await Promise.all(batch);
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    for (const v of verdicts) {
      expect(v.isValid).toBe(true);
      expect(v.canonicalAnswer).toBe('Sakamoto Days');
    }

    // Verifica que las instrucciones del sistema incluyan protección explícita contra prompt injection
    const firstCallArg = generateContentMock.mock.calls[0]?.[0] as {
      config?: { systemInstruction?: string };
    };
    expect(firstCallArg?.config?.systemInstruction).toContain(
      'SEGURIDAD CONTRA INYECCIÓN DE INSTRUCCIONES'
    );

    // Deduplicación de sonda en vivo simultánea
    let resolveProbe!: (val: { text: string }) => void;
    generateContentMock.mockImplementationOnce(
      () =>
        new Promise<{ text: string }>((resolve) => {
          resolveProbe = resolve;
        })
    );
    const probes = Promise.all([
      probeGeminiValidatorLive(),
      probeGeminiValidatorLive(),
      probeGeminiValidatorLive(),
    ]);
    resolveProbe({ text: '{"ok":true}' });
    const probeResults = await probes;
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(probeResults.every((p) => p.ok)).toBe(true);
  });

  it('aplica límite global de concurrencia en llamadas a Gemini y degrada con seguridad sin fugas de contador', async () => {
    setMaxConcurrentGeminiCallsForTests(1);

    let releaseFirst!: (val: { text: string }) => void;
    generateContentMock.mockImplementationOnce(
      () =>
        new Promise<{ text: string }>((resolve) => {
          releaseFirst = resolve;
        })
    );

    const question = makeQuestion();
    const firstPromise = validateAnswerWithAI({
      userAnswer: 'Kagurabachi',
      question,
      usedAnswers: [],
    });

    expect(getActiveGeminiCallCount()).toBe(1);

    // Una segunda respuesta distinta mientras la primera está en vuelo debe rechazarse rápido por saturación
    const secondResult = await validateAnswerWithAI({
      userAnswer: 'Dandadan',
      question,
      usedAnswers: [],
    });
    expect(secondResult.isValid).toBe(false);
    expect(secondResult.connectionError).toBe(true);
    expect(generateContentMock).toHaveBeenCalledTimes(1);

    releaseFirst({
      text: JSON.stringify({
        isValid: true,
        canonicalAnswer: 'Kagurabachi',
        confidence: 0.92,
        reason: 'Válido.',
        alreadyUsed: false,
      }),
    });

    const firstResult = await firstPromise;
    expect(firstResult.isValid).toBe(true);
    expect(getActiveGeminiCallCount()).toBe(0);
  });
});
