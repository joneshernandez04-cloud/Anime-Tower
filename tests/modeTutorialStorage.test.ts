import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getModeTutorialStorageKey,
  markModeTutorialSeen,
  readModeTutorialRecord,
  resetModeTutorial,
  shouldShowModeTutorial,
} from '../src/utils/modeTutorialStorage.ts';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Lote 3 — modeTutorialStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks seen state independently per mode and re-shows on newer version', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    expect(shouldShowModeTutorial('classic', 1)).toBe(true);
    expect(shouldShowModeTutorial('versus', 1)).toBe(true);

    expect(markModeTutorialSeen('classic', 1, 'completed')).toBe(true);
    expect(shouldShowModeTutorial('classic', 1)).toBe(false);
    expect(shouldShowModeTutorial('versus', 1)).toBe(true);

    // Newer version prompts again
    expect(shouldShowModeTutorial('classic', 2)).toBe(true);

    // Skip records outcome without touching other modes
    expect(markModeTutorialSeen('versus', 1, 'skipped')).toBe(true);
    expect(readModeTutorialRecord('versus')?.outcome).toBe('skipped');
    expect(readModeTutorialRecord('classic')?.outcome).toBe('completed');

    // Resetting one mode leaves others intact
    expect(resetModeTutorial('classic')).toBe(true);
    expect(shouldShowModeTutorial('classic', 1)).toBe(true);
    expect(shouldShowModeTutorial('versus', 1)).toBe(false);
  });

  it('fails gracefully when window/localStorage are missing or throw errors', () => {
    vi.stubGlobal('window', undefined);
    expect(shouldShowModeTutorial('daily', 1)).toBe(true);
    expect(markModeTutorialSeen('daily', 1, 'completed')).toBe(false);
    expect(resetModeTutorial('daily')).toBe(false);

    vi.stubGlobal('window', {
      localStorage: {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
        removeItem() {
          throw new Error('SecurityError');
        },
      },
    });
    expect(shouldShowModeTutorial('daily', 1)).toBe(true);
    expect(markModeTutorialSeen('daily', 1, 'skipped')).toBe(false);
  });

  it('ignores corrupted or invalid JSON records', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    storage.setItem(getModeTutorialStorageKey('tournament'), '{not-valid-json');
    expect(readModeTutorialRecord('tournament')).toBeNull();
    expect(shouldShowModeTutorial('tournament', 1)).toBe(true);

    storage.setItem(
      getModeTutorialStorageKey('tournament'),
      JSON.stringify({ version: 'bad', outcome: 'unknown' })
    );
    expect(readModeTutorialRecord('tournament')).toBeNull();
    expect(shouldShowModeTutorial('tournament', 1)).toBe(true);
  });
});
