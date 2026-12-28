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
    expect(dailySrc).toContain('extraSection={');
    expect(dailySrc).toContain('{rankingSection}');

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
    expect(gamePlaySrc).toContain(
      "isDaily\n            ? (dailyAdapter?.modeLabel ?? 'Reto Diario · Experto')"
    );
  });

  it('DailyChallengeScreen wires Clásico / Experto selector to the dual API without duplicating gameplay or results screens', () => {
    const apiSrc = readRepoFile('src/services/dailyChallengeApi.ts');

    // Mode selector buttons and dynamic titles in Spanish
    expect(dailySrc).toContain('data-testid="daily-mode-selector"');
    expect(dailySrc).toContain('data-testid={`daily-mode-${mode}-btn`}');
    expect(dailySrc).toContain("'Reto Diario · Clásico'");
    expect(dailySrc).toContain("'Reto Diario · Experto'");
    expect(dailySrc).toContain('modeLabel: getDailyModeTitle(adapterMode)');

    // Expert caps shown only for Expert, hidden for Classic
    expect(dailySrc).toContain("selectedMode === 'expert' && (");
    expect(dailySrc).toContain('data-testid="daily-expert-caps"');

    // API client keeps backward compatibility (omits mode when undefined) and forwards explicit mode
    expect(apiSrc).toContain('export type DailyChallengeMode = \'expert\' | \'classic\';');
    expect(apiSrc).toContain("const query = mode ? `?mode=${encodeURIComponent(mode)}` : '';");
    expect(apiSrc).toContain('const payload = mode ? { mode } : {};');
    expect(apiSrc).toContain("if (mode) params.set('mode', mode);");

    // Request sequence guards prevent stale cross-mode responses
    expect(dailySrc).toContain('todayReqIdRef');
    expect(dailySrc).toContain('rankingReqIdRef');
    expect(dailySrc).toContain('if (reqId !== todayReqIdRef.current) return;');
    expect(dailySrc).toContain('if (reqId !== rankingReqIdRef.current) return;');

    // Mode switcher remains available on ResultsScreen via extraSection without modifying ResultsScreen
    expect(dailySrc).toContain('{modeSelector}');
    expect(dailySrc).toContain('modeBadgeLabel={`${getDailyModeTitle(effectiveMode).toUpperCase()} · ${challenge.challengeDate} UTC`}');
    expect(dailySrc).toContain('void loadRanking(challenge.challengeDate, adapterMode)');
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
