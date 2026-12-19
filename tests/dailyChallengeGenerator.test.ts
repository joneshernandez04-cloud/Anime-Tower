import { describe, expect, it, vi } from 'vitest';
import { getTopicById } from '../src/game/catalog.ts';
import {
  DAILY_EXPERT_SINGLE_ANSWERS,
  DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
  getRegisteredExpertSingleTopicIds,
} from '../src/game/data/dailyExpertSingleAnswers.ts';
import {
  normalizeAnswerText,
  resolveEquivalentCanonicalId,
} from '../src/game/matcher.ts';
import {
  DAILY_CHALLENGE_FLOOR_DURATION_MS,
  DAILY_CHALLENGE_GENERATOR_VERSION,
  DAILY_CHALLENGE_TOTAL_FLOORS,
  EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR,
  computeDailyChallengeSeedHash,
  createSeededPrng,
  generateDailyChallengeDefinition,
  getEligibleDailyChallengeTopicIds,
  selectDailyTopicId,
  verifyExpertSequenceSolvability,
} from '../src/server/dailyChallengeQuestionProvider.ts';

describe('Expert Daily Challenge curated singleton bank', () => {
  it('registers 10 pilot topics with verified metadata and unique IDs', () => {
    const topicIds = getRegisteredExpertSingleTopicIds();
    expect(topicIds.length).toBeGreaterThanOrEqual(8);
    expect(topicIds.length).toBeLessThanOrEqual(10);

    const seenEntryIds = new Set<string>();
    for (const topicId of topicIds) {
      expect(getTopicById(topicId)).toBeDefined();
      const entries = DAILY_EXPERT_SINGLE_ANSWERS[topicId];
      expect(entries.length).toBeGreaterThanOrEqual(1);

      for (const entry of entries) {
        expect(entry.topicId).toBe(topicId);
        expect(seenEntryIds.has(entry.id)).toBe(false);
        seenEntryIds.add(entry.id);

        expect(entry.prompt.trim().length).toBeGreaterThanOrEqual(20);
        expect(entry.canonicalName.trim().length).toBeGreaterThanOrEqual(2);
        expect(entry.canonicalId).toBe(
          resolveEquivalentCanonicalId(entry.canonicalId)
        );
        expect(
          normalizeAnswerText(entry.mostObviousAnswer)
        ).toBe(normalizeAnswerText(entry.canonicalName));
        expect(entry.evidence.trim().length).toBeGreaterThanOrEqual(15);
        expect(entry.curationNotes.trim().length).toBeGreaterThanOrEqual(10);
        expect(entry.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(entry.schemaVersion).toBe(DAILY_EXPERT_SINGLE_SCHEMA_VERSION);
      }
    }
  });

  it('qualifies all 10 pilot topics as fully eligible for Expert Daily Challenge', () => {
    const registered = getRegisteredExpertSingleTopicIds().sort();
    const eligible = getEligibleDailyChallengeTopicIds().sort();
    expect(eligible).toEqual(registered);
  });
});

describe('verifyExpertSequenceSolvability', () => {
  it('accepts a valid sequence where Floor 7 singleton x appears as a trap in an earlier floor', () => {
    const sets = [
      new Set(['a', 'x']), // trap: x is also valid on Floor 1
      new Set(['b', 'c']),
      new Set(['d', 'e']),
      new Set(['f', 'g']),
      new Set(['h', 'i']),
      new Set(['j', 'k']),
      new Set(['x']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(true);
    expect(res.matchingSize).toBe(6);
    expect(res.witnessRoute).toHaveLength(7);
    expect(res.witnessRoute?.[6]).toBe('x');
    expect(new Set(res.witnessRoute).size).toBe(7);
    for (let i = 0; i < 7; i += 1) {
      expect(sets[i].has(res.witnessRoute![i])).toBe(true);
    }
  });

  it('rejects an invalid sequence where two prior floors compete for the same single remaining answer after removing x', () => {
    const sets = [
      new Set(['a', 'x']),
      new Set(['a', 'x']),
      new Set(['b', 'c']),
      new Set(['d', 'e']),
      new Set(['f', 'g']),
      new Set(['h', 'i']),
      new Set(['x']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(false);
    expect(res.witnessRoute).toBeNull();
    expect(res.matchingSize).toBe(5);
  });

  it('accepts a valid sequence of seven disjoint sets respecting [4,4,3,3,2,2,1]', () => {
    const sets = [
      new Set(['a1', 'a2', 'a3', 'a4']),
      new Set(['b1', 'b2', 'b3', 'b4']),
      new Set(['c1', 'c2', 'c3']),
      new Set(['d1', 'd2', 'd3']),
      new Set(['e1', 'e2']),
      new Set(['f1', 'f2']),
      new Set(['g1']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(true);
    expect(res.matchingSize).toBe(6);
    expect(new Set(res.witnessRoute).size).toBe(7);
    expect(res.witnessRoute?.[6]).toBe('g1');
  });

  it('rejects a sequence that respects cardinality bounds but has no complete route', () => {
    // Floors 4, 5, 6 share only 2 entities {y, z} -> impossible Hall subset
    const sets = [
      new Set(['a', 'b', 'c']),
      new Set(['d', 'e', 'f']),
      new Set(['g', 'h', 'i']),
      new Set(['y', 'z']),
      new Set(['y', 'z']),
      new Set(['y', 'z']),
      new Set(['x']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(false);
    expect(res.witnessRoute).toBeNull();
  });

  it('rejects a sequence with an empty floor', () => {
    const sets = [
      new Set(['a', 'b']),
      new Set<string>(),
      new Set(['c', 'd']),
      new Set(['e', 'f']),
      new Set(['g', 'h']),
      new Set(['i', 'j']),
      new Set(['x']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(false);
    expect(res.reason).toContain('piso 2');
  });

  it('rejects a sequence whose Floor 7 has more than one canonical entity', () => {
    const sets = [
      new Set(['a1', 'a2']),
      new Set(['b1', 'b2']),
      new Set(['c1', 'c2']),
      new Set(['d1', 'd2']),
      new Set(['e1', 'e2']),
      new Set(['f1', 'f2']),
      new Set(['x1', 'x2']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(false);
    expect(res.reason).toContain('máximo permitido: 1');
  });

  it('rejects any floor exceeding EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR', () => {
    const sets = [
      new Set(['a1', 'a2', 'a3', 'a4', 'a5']), // exceeds 4
      new Set(['b1', 'b2']),
      new Set(['c1', 'c2']),
      new Set(['d1', 'd2']),
      new Set(['e1', 'e2']),
      new Set(['f1', 'f2']),
      new Set(['x']),
    ];

    const res = verifyExpertSequenceSolvability(sets);
    expect(res.solvable).toBe(false);
    expect(res.reason).toContain('máximo permitido: 4');
  });
});

describe('Deterministic Daily Challenge generator', () => {
  it('locks the Expert contract constants', () => {
    expect(DAILY_CHALLENGE_TOTAL_FLOORS).toBe(7);
    expect(DAILY_CHALLENGE_FLOOR_DURATION_MS).toBe(30_000);
    expect(DAILY_CHALLENGE_GENERATOR_VERSION).toBe('daily-expert-v1');
    expect(EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR).toEqual({
      1: 4,
      2: 4,
      3: 3,
      4: 3,
      5: 2,
      6: 2,
      7: 1,
    });
  });

  it('produces identical sequences for the same UTC date and version without calling Math.random()', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random() must not be called by Daily Challenge generator');
    });

    try {
      const fixedCreatedAt = '2026-12-19T00:00:00.000Z';
      const first = generateDailyChallengeDefinition({
        challengeDate: '2026-12-19',
        createdAt: fixedCreatedAt,
      });
      const second = generateDailyChallengeDefinition({
        challengeDate: '2026-12-19',
        createdAt: fixedCreatedAt,
      });

      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      if (!first.ok || !second.ok) return;

      expect(second.definition).toEqual(first.definition);
      expect(first.definition.seedHash).toBe(
        computeDailyChallengeSeedHash(
          DAILY_CHALLENGE_GENERATOR_VERSION,
          '2026-12-19',
          first.definition.topicId
        )
      );
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('produces distinct topics and sequences across consecutive dates', () => {
    const topics = new Set<string>();
    for (let day = 1; day <= 10; day += 1) {
      const date = `2026-12-${String(day).padStart(2, '0')}`;
      const topic = selectDailyTopicId(date);
      expect(topic).not.toBeNull();
      topics.add(topic!);
    }
    expect(topics.size).toBe(10);
  });

  it('generates a valid, solvable 7-floor Expert tower for EVERY eligible pilot topic', () => {
    const eligible = getEligibleDailyChallengeTopicIds();
    expect(eligible.length).toBe(10);

    for (const topicId of eligible) {
      const res = generateDailyChallengeDefinition({
        challengeDate: '2026-12-19',
        topicIdOverride: topicId,
        createdAt: '2026-12-19T00:00:00.000Z',
      });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const { questions, witnessRouteCanonicalIds } = res.definition;
      expect(questions).toHaveLength(7);
      expect(witnessRouteCanonicalIds).toHaveLength(7);
      expect(new Set(witnessRouteCanonicalIds).size).toBe(7);

      const seenSourceIds = new Set<string>();
      for (let idx = 0; idx < 7; idx += 1) {
        const floor = idx + 1;
        const q = questions[idx];
        const maxAllowed = EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[floor];

        expect(q.floor).toBe(floor);
        expect(seenSourceIds.has(q.sourceQuestionId)).toBe(false);
        seenSourceIds.add(q.sourceQuestionId);

        expect(q.allowedCanonicalIds.length).toBeGreaterThanOrEqual(1);
        expect(q.allowedCanonicalIds.length).toBeLessThanOrEqual(maxAllowed);
        expect(q.allowedCanonicalIds).toContain(q.mostObviousCanonicalId);
        expect(q.allowedCanonicalIds).toContain(witnessRouteCanonicalIds[idx]);

        if (floor === 7) {
          expect(q.allowedCanonicalIds).toHaveLength(1);
          expect(q.origin).toBe('curated_expert_single');
          expect(q.alternativeAnswers).toEqual([]);
        }
      }

      const recheck = verifyExpertSequenceSolvability(
        questions.map((q) => new Set(q.allowedCanonicalIds))
      );
      expect(recheck.solvable).toBe(true);
    }
  });

  it('rejects invalid dates and ineligible topics cleanly', () => {
    const badDate = generateDailyChallengeDefinition({ challengeDate: '2026-02-30' });
    expect(badDate.ok).toBe(false);
    if (!badDate.ok) expect(badDate.code).toBe('INVALID_DATE');

    const badTopic = generateDailyChallengeDefinition({
      challengeDate: '2026-12-19',
      topicIdOverride: 'non-existent-topic',
    });
    expect(badTopic.ok).toBe(false);
    if (!badTopic.ok) expect(badTopic.code).toBe('NO_ELIGIBLE_TOPICS');
  });

  it('seeded PRNG produces repeatable values inside [0, 1)', () => {
    const a = createSeededPrng('abcdef0123456789');
    const b = createSeededPrng('abcdef0123456789');
    for (let i = 0; i < 10; i += 1) {
      const va = a();
      const vb = b();
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
    }
  });
});
