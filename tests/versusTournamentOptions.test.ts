import { describe, expect, it, vi } from 'vitest';
import { VersusMatchEngine } from '../src/server/versusMatchEngine.ts';

function makeCallbacks() {
  return {
    onStateChanged: vi.fn(),
    onPrivateFeedback: vi.fn(),
    onPrivatePlayerMessage: vi.fn(),
    onMatchFinished: vi.fn(),
    onKickNonRematchPlayers: vi.fn(),
    onHostChanged: vi.fn(),
    onReturnToLobby: vi.fn(),
    onRoomClosed: vi.fn(),
  };
}

describe('Lote 4 — VersusMatchEngine maxSuddenDeathRounds option', () => {
  it('accepts omitted (default 3), explicit 3, positive integers, and null (unlimited for tournaments)', () => {
    const eDefault = new VersusMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      useAi: false,
      callbacks: makeCallbacks(),
    });
    eDefault.dispose();

    const eExplicit3 = new VersusMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      useAi: false,
      maxSuddenDeathRounds: 3,
      callbacks: makeCallbacks(),
    });
    eExplicit3.dispose();

    const eUnlimited = new VersusMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      useAi: false,
      maxSuddenDeathRounds: null,
      callbacks: makeCallbacks(),
    });
    eUnlimited.dispose();
  });

  it.each([0, -1, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid maxSuddenDeathRounds=%s',
    (invalidValue) => {
      expect(() => {
        new VersusMatchEngine({
          topicId: 'naruto',
          topicName: 'Naruto',
          useAi: false,
          maxSuddenDeathRounds: invalidValue,
          callbacks: makeCallbacks(),
        });
      }).toThrow(/Invalid maxSuddenDeathRounds/);
    }
  );
});
