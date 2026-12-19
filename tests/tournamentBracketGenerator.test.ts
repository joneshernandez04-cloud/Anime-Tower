import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  generateTournamentBracket,
  nextPowerOfTwo,
  type TournamentBracketParticipantInput,
} from '../src/server/tournamentBracketGenerator.ts';

function makeParticipants(count: number): TournamentBracketParticipantInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    playerId: `player-${idx + 1}`,
    displayName: `Jugador ${idx + 1}`,
    avatarId: 'classic_climber',
  }));
}

function makeSeededRng(seed: number): (maxExclusive: number) => number {
  let state = seed >>> 0;
  return (maxExclusive: number) => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state >>> 16) % maxExclusive;
  };
}

describe('Lote 3 — tournamentBracketGenerator', () => {
  const sizes = [2, 3, 5, 7, 8, 10, 13, 16, 17, 24, 32] as const;

  it('never calls Math.random() in source code', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/tournamentBracketGenerator.ts'),
      'utf8'
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(codeOnly.includes('Math.random(')).toBe(false);
  });

  it('rejects invalid participant counts and duplicates', () => {
    expect(() => generateTournamentBracket([])).toThrow();
    expect(() => generateTournamentBracket(makeParticipants(1))).toThrow();
    expect(() => generateTournamentBracket(makeParticipants(33))).toThrow();
    expect(() =>
      generateTournamentBracket([
        { playerId: 'dup', displayName: 'A', avatarId: 'classic_climber' },
        { playerId: 'dup', displayName: 'B', avatarId: 'classic_climber' },
      ])
    ).toThrow();
  });

  it.each(sizes)(
    'builds valid single-elimination bracket with zero double-BYE pairs for N=%i',
    (n) => {
      const participants = makeParticipants(n);
      const bracket = generateTournamentBracket(participants);

      const expectedSize = nextPowerOfTwo(n);
      const expectedByes = expectedSize - n;
      const expectedRounds = Math.log2(expectedSize);
      const expectedPairsR1 = expectedSize / 2;
      const expectedRealR1 = expectedPairsR1 - expectedByes;

      expect(bracket.participantCount).toBe(n);
      expect(bracket.bracketSize).toBe(expectedSize);
      expect(bracket.byeCount).toBe(expectedByes);
      expect(bracket.totalRounds).toBe(expectedRounds);
      expect(bracket.round1PairCount).toBe(expectedPairsR1);
      expect(bracket.round1RealMatchCount).toBe(expectedRealR1);
      expect(bracket.totalRealMatchesExpected).toBe(n - 1);

      // Corrected individual BYE probability: P(BYE) = B / N
      expect(bracket.individualByeProbability).toBeCloseTo(expectedByes / n, 12);
      expect(bracket.round1PairByeProportion).toBeCloseTo(
        expectedByes / expectedPairsR1,
        12
      );

      // Total nodes in full binary tree = S - 1
      expect(bracket.matches).toHaveLength(expectedSize - 1);

      // Every node has unique ID
      const byId = new Map(bracket.matches.map((m) => [m.id, m]));
      expect(byId.size).toBe(bracket.matches.length);

      // Round 1 checks: no double-BYE, every player appears exactly once
      const r1 = bracket.matches.filter((m) => m.roundNumber === 1);
      expect(r1).toHaveLength(expectedPairsR1);
      const seenR1Players = new Set<string>();
      let byeNodes = 0;

      for (const m of r1) {
        expect(!(m.slotAPlayerId === null && m.slotBPlayerId === null)).toBe(true);
        if (m.isBye) {
          byeNodes += 1;
          expect(m.status).toBe('bye');
          expect(m.finishReason).toBe('bye');
          expect(m.winnerPlayerId).not.toBeNull();
          const hasA = m.slotAPlayerId !== null;
          const hasB = m.slotBPlayerId !== null;
          expect(hasA !== hasB).toBe(true);
        } else {
          expect(m.status).toBe('check_in');
          expect(m.slotAPlayerId).not.toBeNull();
          expect(m.slotBPlayerId).not.toBeNull();
          expect(m.winnerPlayerId).toBeNull();
        }
        if (m.slotAPlayerId) {
          expect(seenR1Players.has(m.slotAPlayerId)).toBe(false);
          seenR1Players.add(m.slotAPlayerId);
        }
        if (m.slotBPlayerId) {
          expect(seenR1Players.has(m.slotBPlayerId)).toBe(false);
          seenR1Players.add(m.slotBPlayerId);
        }
      }
      expect(seenR1Players.size).toBe(n);
      expect(byeNodes).toBe(expectedByes);

      // Real match potential count across entire bracket = (S - 1) - B = N - 1
      const nonByeNodes = bracket.matches.filter((m) => !m.isBye);
      expect(nonByeNodes).toHaveLength(n - 1);

      // Exactly 1 final match with nextMatchId = null, all others link cleanly to next round without cycles
      const finals = bracket.matches.filter((m) => m.nextMatchId === null);
      expect(finals).toHaveLength(1);
      expect(finals[0].roundNumber).toBe(expectedRounds);

      for (const m of bracket.matches) {
        if (m.roundNumber < expectedRounds) {
          expect(m.nextMatchId).not.toBeNull();
          expect(m.nextMatchSlot).toMatch(/^[ab]$/);
          const next = byId.get(m.nextMatchId!);
          expect(next).toBeDefined();
          expect(next!.roundNumber).toBe(m.roundNumber + 1);
          // Every node reaches final without cycles
          let cur = m;
          const visited = new Set<string>();
          while (cur.nextMatchId !== null) {
            expect(visited.has(cur.id)).toBe(false);
            visited.add(cur.id);
            cur = byId.get(cur.nextMatchId)!;
          }
          expect(cur.id).toBe(finals[0].id);
        }
      }

      // Verify BYE winners are pre-placed into Round 2 slots
      if (expectedRounds >= 2) {
        for (const m of r1.filter((x) => x.isBye)) {
          const next = byId.get(m.nextMatchId!)!;
          const placed =
            m.nextMatchSlot === 'a' ? next.slotAPlayerId : next.slotBPlayerId;
          expect(placed).toBe(m.winnerPlayerId);
        }
      }
    }
  );

  it('produces deterministic output when RNG and ID generators are injected', () => {
    const p = makeParticipants(7);
    let seqA = 0;
    let seqB = 0;
    const b1 = generateTournamentBracket(p, {
      randomInt: makeSeededRng(42),
      createId: () => `id-${(seqA += 1)}`,
    });
    const b2 = generateTournamentBracket(p, {
      randomInt: makeSeededRng(42),
      createId: () => `id-${(seqB += 1)}`,
    });
    expect(b1).toEqual(b2);
  });

  it('distributes BYEs uniformly with individual probability B / N (e.g. N=5 -> 3/5)', () => {
    const n = 5;
    const expectedProb = 3 / 5; // 0.6 (NOT 3/4)
    const participants = makeParticipants(n);
    const rng = makeSeededRng(20261219);
    const counts = new Map<string, number>();
    const trials = 1000;

    for (let t = 0; t < trials; t += 1) {
      const bracket = generateTournamentBracket(participants, { randomInt: rng });
      for (const seed of bracket.seeds) {
        if (seed.hasBye) {
          counts.set(seed.playerId, (counts.get(seed.playerId) ?? 0) + 1);
        }
      }
    }

    for (const p of participants) {
      const observed = (counts.get(p.playerId) ?? 0) / trials;
      expect(observed).toBeGreaterThan(expectedProb - 0.08);
      expect(observed).toBeLessThan(expectedProb + 0.08);
    }
  });
});
