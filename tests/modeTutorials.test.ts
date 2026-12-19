import { describe, expect, it } from 'vitest';
import {
  ALL_TUTORIAL_MODE_IDS,
  MODE_TUTORIALS,
  getModeTutorial,
} from '../src/game/modeTutorials.ts';

const VALID_AVATARS = new Set(['luffy_strawhat', 'naruto_uzumaki', 'goku_saiyan']);
const VALID_ANIMATIONS = new Set(['idle', 'climb', 'land', 'victory']);

describe('Lote 3 — modeTutorials catalog', () => {
  it('defines exactly the 7 expected game modes with valid version, steps, avatars, and animations', () => {
    expect(ALL_TUTORIAL_MODE_IDS).toEqual([
      'classic',
      'infinite',
      'daily',
      'versus',
      'survival',
      'tower-rush',
      'tournament',
    ]);

    const seenStepIds = new Set<string>();
    const usedAvatars = new Set<string>();

    for (const modeId of ALL_TUTORIAL_MODE_IDS) {
      const def = getModeTutorial(modeId);
      expect(def).toBe(MODE_TUTORIALS[modeId]);
      expect(def.modeId).toBe(modeId);
      expect(Number.isInteger(def.version) && def.version >= 1).toBe(true);
      expect(def.title.trim().length).toBeGreaterThan(0);
      expect(def.finishLabel.trim().length).toBeGreaterThan(0);
      expect(def.steps.length).toBeGreaterThanOrEqual(3);
      expect(def.steps.length).toBeLessThanOrEqual(5);

      for (const step of def.steps) {
        expect(seenStepIds.has(step.id)).toBe(false);
        seenStepIds.add(step.id);
        expect(step.title.trim().length).toBeGreaterThan(0);
        expect(step.body.trim().length).toBeGreaterThan(0);
        expect(VALID_AVATARS.has(step.avatarId)).toBe(true);
        expect(VALID_ANIMATIONS.has(step.animation)).toBe(true);
        usedAvatars.add(step.avatarId);
      }
    }

    // All 3 guide characters are utilized across the catalog
    expect(usedAvatars).toEqual(VALID_AVATARS);
  });
});
