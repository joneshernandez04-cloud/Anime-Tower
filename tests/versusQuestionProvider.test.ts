import { describe, expect, it } from 'vitest';
import { countUnusedEscapes } from '../src/game/infiniteEngine';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types';
import {
  getVersusEscapeBoundsForFloor,
  hasUnusedValidAnswer,
  validateVersusQuestionForFloor,
  VersusInfiniteQuestionQueue,
} from '../src/server/versusQuestionProvider';

function makeQuestion(
  level: number,
  canonicalNames: string[],
  opts: Partial<TowerQuestion> = {}
): TowerQuestion {
  const knownAnswers = canonicalNames.map((name) => ({
    canonicalId: name.toLowerCase().replace(/\s+/g, '-'),
    canonicalName: name,
    aliases: [name.toLowerCase(), `alias_${name.toLowerCase().replace(/\s+/g, '_')}`],
  }));
  return {
    id: `q_${level}_${canonicalNames.length}`,
    level,
    topicId: 'naruto',
    topicName: 'Naruto',
    difficulty: level >= 11 ? 'Trampa extrema' : 'Difícil',
    difficultyTag: level >= 11 ? 'extremo' : 'dificil',
    prompt: `Pregunta específica de prueba nivel ${level} (${canonicalNames.join(', ')})`,
    mostObviousAnswer: canonicalNames[0] ?? 'Naruto',
    mostObviousCanonicalId: knownAnswers[0]?.canonicalId ?? 'naruto',
    obviousAnswers: canonicalNames,
    knownAnswers,
    closedCanonicalPool: level >= 7,
    referenceNotes: 'Test question',
    ...opts,
  };
}

describe('Lote V2.1 — Alineación Predictiva y Dificultad de Versus Online', () => {
  it('aplica los límites definitivos de entidades canónicas por piso (1–3, 4–7, 8–9, 10–15, 16+)', () => {
    expect(getVersusEscapeBoundsForFloor(1, false)).toEqual({ min: 5, max: null });
    expect(getVersusEscapeBoundsForFloor(4, false)).toEqual({ min: 3, max: null });
    expect(getVersusEscapeBoundsForFloor(5, false)).toEqual({ min: 2, max: null });
    expect(getVersusEscapeBoundsForFloor(7, false)).toEqual({ min: 1, max: 3 });
    expect(getVersusEscapeBoundsForFloor(8, false)).toEqual({ min: 1, max: 3 });
    expect(getVersusEscapeBoundsForFloor(9, false)).toEqual({ min: 1, max: 3 });
    expect(getVersusEscapeBoundsForFloor(10, false)).toEqual({ min: 1, max: 2 });
    expect(getVersusEscapeBoundsForFloor(15, false)).toEqual({ min: 1, max: 2 });
    expect(getVersusEscapeBoundsForFloor(16, false)).toEqual({ min: 1, max: 1 });
    expect(getVersusEscapeBoundsForFloor(25, false)).toEqual({ min: 1, max: 1 });
    expect(getVersusEscapeBoundsForFloor(4, true)).toEqual({ min: 1, max: 1 });
  });

  it('descuenta entidades globalmente selladas y sus alias (no cuenta alias como entidades separadas)', () => {
    const q = makeQuestion(8, ['Naruto Uzumaki', 'Sasuke Uchiha', 'Sakura Haruno', 'Kakashi Hatake']);
    // 4 entities originally -> invalid for Floor 8 (max 3)
    const beforeSeal = validateVersusQuestionForFloor({
      question: q,
      floor: 8,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedQuestions: [],
    });
    expect(beforeSeal.ok).toBe(false);
    expect(beforeSeal.reason).toBe('EXCEEDS_MAX_ESCAPES');
    expect(beforeSeal.unusedCount).toBe(4);

    // Seal "Naruto Uzumaki" via its alias "alias_naruto_uzumaki" -> now 3 canonical entities remain -> valid for Floor 8!
    const used: UsedAnswerRecord[] = [
      {
        level: 2,
        canonicalId: 'naruto-uzumaki',
        canonicalName: 'Naruto Uzumaki',
        rawInput: 'alias_naruto_uzumaki',
        aliases: ['naruto uzumaki', 'alias_naruto_uzumaki'],
      },
    ];
    const afterSeal = validateVersusQuestionForFloor({
      question: q,
      floor: 8,
      isSuddenDeath: false,
      globalUsedAnswers: used,
      askedQuestions: [],
    });
    expect(afterSeal.ok).toBe(true);
    expect(afterSeal.unusedCount).toBe(3);

    // On Floor 10 (max 2) with 3 unused -> rejected until 1 more is sealed
    expect(
      validateVersusQuestionForFloor({
        question: q,
        floor: 10,
        isSuddenDeath: false,
        globalUsedAnswers: used,
        askedQuestions: [],
      }).ok
    ).toBe(false);

    // On Floor 16 (max 1) -> requires exactly 1 unused canonical entity
    const usedThree: UsedAnswerRecord[] = [
      ...used,
      { level: 3, canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', rawInput: 'sasuke', aliases: [] },
      { level: 4, canonicalId: 'sakura-haruno', canonicalName: 'Sakura Haruno', rawInput: 'sakura', aliases: [] },
    ];
    const floor16Check = validateVersusQuestionForFloor({
      question: q,
      floor: 16,
      isSuddenDeath: false,
      globalUsedAnswers: usedThree,
      askedQuestions: [],
    });
    expect(floor16Check.ok).toBe(true);
    expect(floor16Check.unusedCount).toBe(1);

    // If all 4 are sealed -> 0 unused -> rejected everywhere (NO_UNUSED_ANSWERS)
    const usedAllFour: UsedAnswerRecord[] = [
      ...usedThree,
      { level: 5, canonicalId: 'kakashi-hatake', canonicalName: 'Kakashi Hatake', rawInput: 'kakashi', aliases: [] },
    ];
    const exhausted = validateVersusQuestionForFloor({
      question: q,
      floor: 16,
      isSuddenDeath: false,
      globalUsedAnswers: usedAllFour,
      askedQuestions: [],
    });
    expect(exhausted.ok).toBe(false);
    expect(exhausted.reason).toBe('NO_UNUSED_ANSWERS');
    expect(hasUnusedValidAnswer(q, usedAllFour)).toBe(false);
  });

  it('selecciona preguntas predictivas desde el piso 4 al 7 usando el historial global y el banco del Modo Infinito', () => {
    const queue = new VersusInfiniteQuestionQueue({ topicId: 'naruto', useAi: false });
    const asked: string[] = [];
    const globalUsed: UsedAnswerRecord[] = [];

    for (let floor = 1; floor <= 7; floor += 1) {
      const { question } = queue.getQuestionForRound({
        floor,
        isSuddenDeath: false,
        globalUsedAnswers: globalUsed,
        askedPromptsInMatch: asked,
      });
      expect(question.level).toBe(floor);
      expect(asked.includes(question.prompt)).toBe(false);
      expect(countUnusedEscapes(question.knownAnswers, globalUsed)).toBeGreaterThanOrEqual(1);
      asked.push(question.prompt);

      // Simulate 2 players sealing distinct canonical answers each round
      const unusedChoices = question.knownAnswers.filter(
        (k) => countUnusedEscapes([k], globalUsed) >= 1
      );
      for (const choice of unusedChoices.slice(0, 2)) {
        globalUsed.push({
          level: floor,
          canonicalId: choice.canonicalId,
          canonicalName: choice.canonicalName,
          rawInput: choice.canonicalName,
          aliases: choice.aliases,
        });
      }
    }

    // Continue past Floor 7 (Floors 8, 10, 16) without artificial cap
    for (const floor of [8, 10, 16]) {
      const { question } = queue.getQuestionForRound({
        floor,
        isSuddenDeath: false,
        globalUsedAnswers: globalUsed,
        askedPromptsInMatch: asked,
      });
      expect(question.level).toBe(floor);
      expect(countUnusedEscapes(question.knownAnswers, globalUsed)).toBeGreaterThanOrEqual(1);
      asked.push(question.prompt);
    }

    queue.dispose();
  });

  it('revalida la cola anticipada de Gemini después de cada revelación y descarta preguntas imposibles o fuera de rango', async () => {
    const aiF8 = makeQuestion(8, ['Itachi Uchiha', 'Kisame Hoshigaki'], {
      prompt: 'Miembros de Akatsuki pareja original de Konoha/Niebla',
    });
    const aiF9TooBroad = makeQuestion(9, ['A1', 'A2', 'A3', 'A4', 'A5'], {
      prompt: 'Demasiado amplia para piso 9 (5 respuestas)',
    });

    const queue = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      generateInfiniteNext: async () => ({
        questions: [aiF8, aiF9TooBroad],
        source: 'gemini',
      }),
    });

    // Trigger prefetch at Floor 6 -> targetStart = 8
    queue.prefetchUpcoming(7, []);
    await new Promise((r) => setTimeout(r, 30));

    // aiF8 (2 unused <= 3) was accepted; aiF9TooBroad (5 unused > 3) was rejected!
    expect(queue.getUpcomingQueueLength()).toBe(1);

    // Now simulate Floor 7 reveal sealing BOTH Itachi and Kisame globally!
    const updatedGlobalUsed: UsedAnswerRecord[] = [
      { level: 7, canonicalId: 'itachi-uchiha', canonicalName: 'Itachi Uchiha', rawInput: 'itachi', aliases: ['itachi'] },
      { level: 7, canonicalId: 'kisame-hoshigaki', canonicalName: 'Kisame Hoshigaki', rawInput: 'kisame', aliases: ['kisame'] },
    ];
    queue.revalidateAfterReveal(8, updatedGlobalUsed);

    // aiF8 now has 0 unused escapes and MUST be purged from the upcoming queue!
    expect(queue.getUpcomingQueueLength()).toBe(0);

    // When Floor 8 is requested, local recovery provides a valid solvable question instead of the impossible aiF8
    const { question } = queue.getQuestionForRound({
      floor: 8,
      isSuddenDeath: false,
      globalUsedAnswers: updatedGlobalUsed,
      askedPromptsInMatch: [],
    });
    expect(question.prompt).not.toBe(aiF8.prompt);
    expect(hasUnusedValidAnswer(question, updatedGlobalUsed)).toBe(true);
    queue.dispose();
  });

  it('mantiene continuidad sin prompts repetidos en partidas largas (Pisos 1–20) en múltiples temáticas y descuenta obviousAnswers', () => {
    for (const topicId of ['naruto', 'one-piece', 'dragon-ball', 'cultura-general']) {
      const queue = new VersusInfiniteQuestionQueue({ topicId, useAi: false });
      const asked: string[] = [];
      const globalUsed: UsedAnswerRecord[] = [];

      for (let floor = 1; floor <= 20; floor += 1) {
        const { question } = queue.getQuestionForRound({
          floor,
          isSuddenDeath: false,
          globalUsedAnswers: globalUsed,
          askedPromptsInMatch: asked,
        });
        expect(asked.includes(question.prompt)).toBe(false);
        asked.push(question.prompt);

        const unusedChoices = question.knownAnswers.filter(
          (k) => countUnusedEscapes([k], globalUsed) >= 1
        );
        if (unusedChoices.length > 0) {
          globalUsed.push({
            level: floor,
            canonicalId: unusedChoices[0].canonicalId,
            canonicalName: unusedChoices[0].canonicalName,
            rawInput: unusedChoices[0].canonicalName,
            aliases: unusedChoices[0].aliases,
          });
        }
      }
      expect(new Set(asked).size).toBe(20);
      queue.dispose();
    }

    // Also verify obviousAnswers fallback discounts sealed answers when knownAnswers is empty
    const noKnownQ = makeQuestion(8, [], {
      prompt: 'Pregunta específica sin knownAnswers pero con obviousAnswers',
      knownAnswers: [],
      obviousAnswers: ['Goku', 'Vegeta'],
    });
    expect(hasUnusedValidAnswer(noKnownQ, [
      { level: 1, canonicalId: 'goku', canonicalName: 'Goku', rawInput: 'Goku', aliases: [] },
      { level: 2, canonicalId: 'vegeta', canonicalName: 'Vegeta', rawInput: 'Vegeta', aliases: [] },
    ])).toBe(false);
  });

  it('pre-carga Muerte Súbita temprana (< Piso 6) con max 1 y descarta resultados IA obsoletos si globalUsedAnswers cambia en vuelo', async () => {
    let releaseAi!: () => void;
    const aiSd16 = makeQuestion(16, ['Minato Namikaze'], {
      prompt: 'Cuarto Hokage de Konoha en el sello del Kyubi',
    });

    const queue = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      generateInfiniteNext: async () => {
        await new Promise<void>((resolve) => {
          releaseAi = resolve;
        });
        return { questions: [aiSd16], source: 'gemini' };
      },
    });

    // Trigger Sudden Death prefetch while still on Floor 3 (< 6)
    queue.prefetchUpcoming(3, [], true);
    await new Promise((r) => setTimeout(r, 10));

    // While Gemini is in-flight, Minato gets sealed globally!
    queue.revalidateAfterReveal(
      3,
      [{ level: 3, canonicalId: 'minato-namikaze', canonicalName: 'Minato Namikaze', rawInput: 'Minato', aliases: ['minato'] }],
      true
    );

    releaseAi();
    await new Promise((r) => setTimeout(r, 20));

    // Because prefetch revalidates against LATEST globalUsedAnswers, aiSd16 (now 0 unused) is NOT queued!
    expect(queue.getUpcomingQueueLength()).toBe(0);

    // Also verify BELOW_MIN_ESCAPES & CONCEPTUAL_DUPLICATE checks
    const narrowF4 = makeQuestion(4, ['Uno', 'Dos'], {
      prompt: 'Solo dos respuestas en piso 4',
    });
    expect(
      validateVersusQuestionForFloor({
        question: narrowF4,
        floor: 4,
        isSuddenDeath: false,
        globalUsedAnswers: [],
        askedQuestions: [],
      }).reason
    ).toBe('BELOW_MIN_ESCAPES');

    const conceptualDup = makeQuestion(16, ['Minato Namikaze'], {
      prompt: 'Personaje conocido como el Relámpago Amarillo que selló al Kyubi en su hijo',
    });
    expect(
      validateVersusQuestionForFloor({
        question: conceptualDup,
        floor: 16,
        isSuddenDeath: true,
        globalUsedAnswers: [],
        askedQuestions: [aiSd16],
      }).reason
    ).toBe('CONCEPTUAL_DUPLICATE');

    queue.dispose();
  });
});
