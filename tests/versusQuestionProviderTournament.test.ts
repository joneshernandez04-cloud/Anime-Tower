import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { VersusInfiniteQuestionQueue } from '../src/server/versusQuestionProvider.ts';
import type { TowerQuestion } from '../src/game/types.ts';

function samplePacket(): TowerQuestion[] {
  return [
    {
      id: 'tq-1',
      level: 1,
      categoryId: 'naruto',
      difficulty: 'Fácil',
      prompt: 'Pregunta compartida #1',
      canonicalAnswers: ['Naruto Uzumaki'],
    } as unknown as TowerQuestion,
    {
      id: 'tq-2',
      level: 2,
      categoryId: 'naruto',
      difficulty: 'Media',
      prompt: 'Pregunta compartida #2',
      canonicalAnswers: ['Sasuke Uchiha'],
    } as unknown as TowerQuestion,
  ];
}

describe('Lote 4 — VersusQuestionProvider tournament shared packet & deterministic SD', () => {
  it('never calls Math.random() in VersusQuestionProvider source', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/versusQuestionProvider.ts'),
      'utf8'
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(codeOnly.includes('Math.random(')).toBe(false);
  });

  it('serves identical preloaded packet with defensive deep cloning and independent cursors', () => {
    const shared = samplePacket();
    const q1 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: false,
      preloadedQuestions: shared,
      tournamentRoundSeed: 'round-seed-alpha-001',
    });
    const q2 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: false,
      preloadedQuestions: shared,
      tournamentRoundSeed: 'round-seed-alpha-001',
    });

    // Mutating caller packet after construction must not affect either queue
    shared[0].prompt = 'MUTATED';

    const a1 = q1.getQuestionForRound({
      floor: 1,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedPromptsInMatch: [],
    });
    const a2 = q1.getQuestionForRound({
      floor: 2,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedPromptsInMatch: [a1.question.prompt],
    });

    // q2 cursor is completely independent: still starts at #1!
    const b1 = q2.getQuestionForRound({
      floor: 1,
      isSuddenDeath: false,
      globalUsedAnswers: [],
      askedPromptsInMatch: [],
    });

    expect(a1.question.prompt).toBe('Pregunta compartida #1');
    expect(a2.question.prompt).toBe('Pregunta compartida #2');
    expect(b1.question.prompt).toBe('Pregunta compartida #1');
    expect(a1.question).not.toBe(b1.question);

    q1.dispose();
    q2.dispose();
  });

  it('produces identical deterministic Sudden Death sequences for same roundSeed and skips Gemini prefetch', () => {
    const generateSpy = vi.fn();
    const q1 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      generateInfiniteNext: generateSpy,
      tournamentRoundSeed: 'seed-same-round-xyz',
    });
    const q2 = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: true,
      generateInfiniteNext: generateSpy,
      tournamentRoundSeed: 'seed-same-round-xyz',
    });

    // Prefetch MUST be skipped in tournament mode
    q1.prefetchUpcoming(16, [], true);
    q2.prefetchUpcoming(16, [], true);
    expect(generateSpy).not.toHaveBeenCalled();

    const seq1 = [1, 2, 3, 4].map(
      (i) =>
        q1.getQuestionForRound({
          floor: 16 + i,
          isSuddenDeath: true,
          globalUsedAnswers: [],
          askedPromptsInMatch: [],
        }).question.prompt
    );
    const seq2 = [1, 2, 3, 4].map(
      (i) =>
        q2.getQuestionForRound({
          floor: 16 + i,
          isSuddenDeath: true,
          globalUsedAnswers: [],
          askedPromptsInMatch: [],
        }).question.prompt
    );
    expect(seq1).toEqual(seq2);

    q1.dispose();
    q2.dispose();
  });
});
