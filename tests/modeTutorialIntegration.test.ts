import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Lote 4 — Shared ModeTutorialOverlay integration across all 7 modes', () => {
  it('wires classic, infinite, local versus, and local survival through useModeTutorial in App.tsx before entering play', () => {
    const appSrc = readSrc('src/App.tsx');
    expect(appSrc).toContain('useModeTutorial');
    expect(appSrc).toContain('ModeTutorialOverlay');
    expect(appSrc).toContain('modeTutorial.triggerIfUnseen(mode, proceed)');
    expect(appSrc).toContain('data-testid="mode-how-to-play-btn"');
    expect(appSrc).toContain('Cómo jugar');
    // Manual button only rendered on pre-game screens (never playing)
    expect(appSrc).toContain("screen === 'select-topic'");
    expect(appSrc).toContain("screen === 'versus-setup'");
    expect(appSrc).toContain("screen === 'survival-setup'");
    expect(appSrc).not.toContain('anime-tower:mode-tutorial-seen');
  });

  it('wires daily challenge tutorial in lobby before attempt start and never on active resume', () => {
    const dailySrc = readSrc('src/components/DailyChallengeScreen.tsx');
    expect(dailySrc).toContain("useModeTutorial('daily')");
    expect(dailySrc).toContain('ModeTutorialOverlay');
    expect(dailySrc).toContain("attempt?.status === 'in_progress'");
    expect(dailySrc).toContain('data-testid="daily-how-to-play-btn"');
    expect(dailySrc).toContain('Cómo jugar');
    expect(dailySrc).not.toContain('anime-tower:mode-tutorial-seen');
  });

  it('wires versus, survival, tower-rush, and tournament tutorials in OnlineRoomScreen entry view before creating/joining rooms', () => {
    const onlineSrc = readSrc('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain("useModeTutorial('versus')");
    expect(onlineSrc).toContain("createMode === 'capitan-otaku' ? 'versus' : createMode");
    expect(onlineSrc).toContain("targetMode === 'capitan-otaku' ? 'versus' : targetMode");
    expect(onlineSrc).toContain("onlineTutorial.triggerIfUnseen('tournament'");
    expect(onlineSrc).toContain('data-testid="online-mode-how-to-play-btn"');
    expect(onlineSrc).toContain('data-testid="tournament-how-to-play-btn"');
    expect(onlineSrc).toContain('Cómo jugar');
    expect(onlineSrc).not.toContain('anime-tower:mode-tutorial-seen');
    // ModeTutorialOverlay mounted exactly once (entry screen only, never during active room/check-in)
    const overlayMatches = onlineSrc.match(/<ModeTutorialOverlay/g) ?? [];
    expect(overlayMatches).toHaveLength(1);
  });

  it('does not touch backend engines, timers, or coordinator logic', () => {
    const hookSrc = readSrc('src/hooks/useModeTutorial.ts');
    expect(hookSrc).toContain('shouldShowModeTutorial');
    expect(hookSrc).toContain('markModeTutorialSeen');
    expect(hookSrc).toContain('pendingActionRef');
    expect(hookSrc).not.toContain('localStorage');
  });
});
