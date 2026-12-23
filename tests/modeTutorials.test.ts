import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_TUTORIAL_MODE_IDS,
  MODE_TUTORIALS,
  getModeTutorial,
} from '../src/game/modeTutorials.ts';

interface ManifestAsset {
  relativePath: string;
  publicPath: string;
  bytes: number;
  sha256: string;
}

interface ManifestStep {
  id: string;
  media: {
    mp4: ManifestAsset;
    webm: ManifestAsset;
    poster: ManifestAsset;
  };
}

interface TutorialManifest {
  tutorialVersion: number;
  modeCount: number;
  stepCount: number;
  videoCount: number;
  posterCount: number;
  modes: Array<{
    modeId: string;
    steps: ManifestStep[];
  }>;
}

describe('Lote 7 — modeTutorials v2 catalog & manifest integrity', () => {
  it('defines exactly 7 modes at version 2 with 22 unique steps and verified media paths', () => {
    expect(ALL_TUTORIAL_MODE_IDS).toEqual([
      'classic',
      'infinite',
      'daily',
      'versus',
      'survival',
      'tower-rush',
      'tournament',
    ]);

    const manifestPath = path.resolve(process.cwd(), 'public/tutorials/manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TutorialManifest;

    expect(manifest.tutorialVersion).toBe(2);
    expect(manifest.modeCount).toBe(7);
    expect(manifest.stepCount).toBe(22);
    expect(manifest.videoCount).toBe(44);
    expect(manifest.posterCount).toBe(22);

    const manifestStepMap = new Map<string, ManifestStep>();
    for (const mode of manifest.modes) {
      for (const step of mode.steps) {
        manifestStepMap.set(step.id, step);
      }
    }

    const seenStepIds = new Set<string>();
    const seenPaths = new Set<string>();

    for (const modeId of ALL_TUTORIAL_MODE_IDS) {
      const def = getModeTutorial(modeId);
      expect(def).toBe(MODE_TUTORIALS[modeId]);
      expect(def.modeId).toBe(modeId);
      expect(def.version).toBe(2);
      expect(def.title.trim().length).toBeGreaterThan(0);
      expect(def.finishLabel.trim().length).toBeGreaterThan(0);
      expect(def.steps.length).toBeGreaterThanOrEqual(3);
      expect(def.steps.length).toBeLessThanOrEqual(4);

      for (const step of def.steps) {
        expect(seenStepIds.has(step.id)).toBe(false);
        seenStepIds.add(step.id);

        expect(step.title.trim().length).toBeGreaterThan(0);
        expect(step.body.trim().length).toBeGreaterThan(0);
        expect(step.media.alt.trim().length).toBeGreaterThan(0);

        const mStep = manifestStepMap.get(step.id);
        expect(mStep).toBeDefined();

        expect(step.media.mp4Src).toBe(mStep!.media.mp4.publicPath);
        expect(step.media.webmSrc).toBe(mStep!.media.webm.publicPath);
        expect(step.media.posterSrc).toBe(mStep!.media.poster.publicPath);

        for (const [kind, publicSrc] of [
          ['mp4', step.media.mp4Src],
          ['webm', step.media.webmSrc],
          ['poster', step.media.posterSrc],
        ] as const) {
          expect(publicSrc.startsWith(`/tutorials/${modeId}/`)).toBe(true);
          expect(seenPaths.has(publicSrc)).toBe(false);
          seenPaths.add(publicSrc);

          const diskPath = path.resolve(process.cwd(), 'public', publicSrc.slice(1));
          expect(fs.existsSync(diskPath)).toBe(true);
          const stat = fs.statSync(diskPath);
          expect(stat.size).toBe(mStep!.media[kind].bytes);
          const hash = crypto.createHash('sha256').update(fs.readFileSync(diskPath)).digest('hex');
          expect(hash).toBe(mStep!.media[kind].sha256);
        }
      }
    }

    expect(seenStepIds.size).toBe(22);
    expect(seenPaths.size).toBe(66);
  });

  it('includes the approved copy updates for survival-1, versus-2, and daily-1 / daily-3 badges', () => {
    const survival1 = getModeTutorial('survival').steps.find((s) => s.id === 'survival-1');
    const versus2 = getModeTutorial('versus').steps.find((s) => s.id === 'versus-2');
    const daily1 = getModeTutorial('daily').steps.find((s) => s.id === 'daily-1');
    const daily3 = getModeTutorial('daily').steps.find((s) => s.id === 'daily-3');

    expect(survival1?.body).toBe(
      'Cada jugador tiene vidas limitadas. Si fallas puedes reintentar; rendirte o agotar el tiempo resta una vida.'
    );
    expect(versus2?.body).toBe(
      'Cuando un jugador acierta, la respuesta se acepta en vivo y queda sellada para los demás.'
    );
    expect(daily1?.body).toBe(
      'Cada día UTC cambia la temática; todos reciben el mismo reto de 7 pisos en Experto.'
    );
    expect(daily1?.badge).toBe('EJEMPLO');
    expect(daily3?.badge).toBe('EJEMPLO');
  });
});
