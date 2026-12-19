import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

describe('Lote 10 — Reutilización estricta del modo Clásico en Reto Diario', () => {
  const dailySrc = readRepoFile('src/components/DailyChallengeScreen.tsx');
  const gamePlaySrc = readRepoFile('src/components/GamePlayScreen.tsx');
  const resultsSrc = readRepoFile('src/components/ResultsScreen.tsx');

  it('DailyChallengeScreen reuses GamePlayScreen and ResultsScreen directly with zero duplicate gameplay UI', () => {
    expect(dailySrc).toContain("from './GamePlayScreen'");
    expect(dailySrc).toContain("from './ResultsScreen'");
    expect(dailySrc).toContain('<GamePlayScreen');
    expect(dailySrc).toContain('dailyAdapter={dailyAdapter}');
    expect(dailySrc).toContain('<ResultsScreen');
    expect(dailySrc).toContain('hidePlayAgain');
    expect(dailySrc).toContain('hideChangeTopic');
    expect(dailySrc).toContain('extraSection={rankingSection}');

    // Ensure no duplicate tower, timer, answer form, or client matcher inside DailyChallengeScreen
    expect(dailySrc).not.toContain('<TowerScene');
    expect(dailySrc).not.toContain('<TowerCinematicIntro');
    expect(dailySrc).not.toContain('<TowerSealedAnswersWidget');
    expect(dailySrc).not.toContain('validatePlayerAnswer');
    expect(dailySrc).not.toContain('validateAnswerLocally');
    expect(dailySrc).not.toContain('setInterval(');
  });

  it('GamePlayScreen bypasses client matcher when dailyAdapter is active and guards intro start against duplicate callbacks', () => {
    const submitStart = gamePlaySrc.indexOf('if (dailyAdapter) {\n      const serverRes = await dailyAdapter.onSubmitAnswer');
    const localValidateCall = gamePlaySrc.indexOf('const verdict = await validatePlayerAnswer(');
    expect(submitStart).toBeGreaterThan(-1);
    expect(localValidateCall).toBeGreaterThan(submitStart);

    // Ensure daily path returns early before calling local validator
    const dailyBranchEnd = gamePlaySrc.indexOf('const verdict = await validatePlayerAnswer(');
    const dailyBranchSlice = gamePlaySrc.slice(submitStart, dailyBranchEnd);
    expect(dailyBranchSlice).toContain('return;');

    // Ensure wrong/duplicate answers do NOT reset the timer
    const dupIdx = dailyBranchSlice.indexOf("serverRes.verdict === 'duplicate'");
    const incIdx = dailyBranchSlice.indexOf("serverRes.verdict === 'incorrect'");
    const correctIdx = dailyBranchSlice.indexOf('// Server-verified correct answer!');
    expect(dupIdx).toBeGreaterThan(-1);
    expect(incIdx).toBeGreaterThan(-1);
    expect(correctIdx).toBeGreaterThan(incIdx);
    expect(dailyBranchSlice.slice(dupIdx, correctIdx)).not.toContain('setTimerResetKey');
    expect(dailyBranchSlice.slice(dupIdx, correctIdx)).not.toContain('remainingMsRef.current =');

    // Ensure duplicate intro completion callbacks cannot call /start twice
    expect(gamePlaySrc).toContain('dailyStartCalledRef');
    expect(gamePlaySrc).toContain('if (dailyStartCalledRef.current) return;');
    expect(gamePlaySrc).toContain("isDaily\n            ? 'Reto Diario · Experto'");
  });

  it('ResultsScreen keeps Classic/Infinite defaults unchanged when optional props are omitted', () => {
    expect(resultsSrc).toContain('extraSection = null');
    expect(resultsSrc).toContain('hidePlayAgain = false');
    expect(resultsSrc).toContain('hideChangeTopic = false');
    expect(resultsSrc).toContain('{!hidePlayAgain && (');
    expect(resultsSrc).toContain('{!hideChangeTopic && (');
    expect(resultsSrc).toContain('{extraSection}');
  });
});
