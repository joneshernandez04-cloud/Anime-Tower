import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  computeServerRemainingSeconds,
  createFloorCountdownEngine,
  DEFAULT_COUNTDOWN_TICK_MS,
} from '../src/hooks/useFloorCountdown';
import {
  createMediaQueryController,
  DESKTOP_LG_MEDIA_QUERY,
  type MediaQueryListLike,
} from '../src/hooks/useIsDesktopLg';

const ROOT = path.resolve(import.meta.dirname, '..');

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Lote 2B — Isolated Floor Countdown Engine (Local Modes)', () => {
  it('completes a full 30s floor at 80ms precision with 1 Hz display updates and <= 2 parent transitions', () => {
    let clockMs = 1000;
    const secondUpdates: number[] = [];
    const urgentUpdates: boolean[] = [];
    const tensionTicks: number[] = [];
    let timeoutCount = 0;

    const engine = createFloorCountdownEngine({
      durationMs: 30_000,
      now: () => clockMs,
      callbacks: {
        onSecondChange: (sec) => secondUpdates.push(sec),
        onUrgentChange: (urgent) => urgentUpdates.push(urgent),
        onTensionTick: (sec) => tensionTicks.push(sec),
        onTimeout: () => {
          timeoutCount += 1;
        },
      },
    });

    engine.start();

    let ticks = 0;
    while (!engine.isTimedOut() && ticks < 500) {
      clockMs += DEFAULT_COUNTDOWN_TICK_MS; // 80ms
      engine.step();
      ticks += 1;
    }

    // 30,000 / 80 = exactly 375 internal ticks
    expect(ticks).toBe(375);
    expect(engine.getRemainingMs()).toBe(0);
    expect(engine.getSecondsDisplay()).toBe(0);
    expect(timeoutCount).toBe(1);

    // Display updated ONLY when integer second changed (29..0 = 30 updates vs 375 previously: -92%)
    expect(secondUpdates.length).toBe(30);
    expect(secondUpdates[0]).toBe(29);
    expect(secondUpdates[secondUpdates.length - 1]).toBe(0);

    // Parent only learns about urgency flip (false -> true at 7s) + timeout (2 callbacks vs 375 renders: -99.5%)
    expect(urgentUpdates).toEqual([true]);
    expect(tensionTicks).toEqual([7, 6, 5, 4, 3, 2, 1]);

    // Stepping after timeout is a safe no-op (no duplicate timeouts)
    clockMs += 500;
    engine.step();
    expect(timeoutCount).toBe(1);
  });

  it('preserves exact millisecond state across pause and resume without drift', () => {
    let clockMs = 0;
    let timeoutCount = 0;

    const engine = createFloorCountdownEngine({
      durationMs: 30_000,
      now: () => clockMs,
      callbacks: {
        onTimeout: () => {
          timeoutCount += 1;
        },
      },
    });

    engine.start();

    // Advance 15.68 seconds (196 ticks of 80ms)
    for (let i = 0; i < 196; i += 1) {
      clockMs += 80;
      engine.step();
    }
    const remainingAtPause = engine.getRemainingMs();
    expect(remainingAtPause).toBe(30_000 - 196 * 80); // 14,320ms

    // Pause for 25 seconds of wall time
    engine.pause();
    clockMs += 25_000;
    engine.step();
    expect(engine.getRemainingMs()).toBe(remainingAtPause);
    expect(timeoutCount).toBe(0);

    // Resume and verify exact remaining duration elapses cleanly
    engine.start();
    clockMs += 80;
    engine.step();
    expect(engine.getRemainingMs()).toBe(remainingAtPause - 80);

    // Finish the rest
    let extraTicks = 0;
    while (!engine.isTimedOut() && extraTicks < 300) {
      clockMs += 80;
      engine.step();
      extraTicks += 1;
    }

    expect(extraTicks).toBe(178); // 178 * 80 = 14,240ms + 80ms = 14,320ms
    expect(engine.getRemainingMs()).toBe(0);
    expect(timeoutCount).toBe(1);
  });

  it('clamps single-tick delta to 250ms against tab throttling and resets cleanly for the next floor', () => {
    let clockMs = 0;
    const urgentUpdates: boolean[] = [];

    const engine = createFloorCountdownEngine({
      durationMs: 10_000,
      now: () => clockMs,
      callbacks: {
        onUrgentChange: (u) => urgentUpdates.push(u),
      },
    });

    engine.start();
    // Simulate a 4-second main-thread stall
    clockMs += 4000;
    engine.step();
    expect(engine.getRemainingMs()).toBe(9750);

    // Run into urgent territory (<= 7s)
    for (let i = 0; i < 35; i += 1) {
      clockMs += 80;
      engine.step();
    }
    expect(engine.isUrgent()).toBe(true);

    // Reset for next floor
    engine.reset(30_000);
    expect(engine.getRemainingMs()).toBe(30_000);
    expect(engine.getSecondsDisplay()).toBe(30);
    expect(engine.isUrgent()).toBe(false);
    expect(engine.isTimedOut()).toBe(false);
    expect(urgentUpdates).toEqual([true, false]);
  });
});

describe('Lote 2B — Server-Synced Countdown Helper (Online Multiplayer)', () => {
  it('synchronizes with positive/negative clockOffsetMs, freezes while validating, and stays idle outside playing phase', () => {
    const serverTurnEndsAt = 1_700_000_030_000;

    // Client clock is 2,000ms behind server (+2000ms offset)
    const secBehind = computeServerRemainingSeconds({
      phase: 'playing',
      turnEndsAt: serverTurnEndsAt,
      pausedRemainingMs: null,
      isValidating: false,
      clockOffsetMs: 2000,
      nowMs: 1_700_000_008_000, // server now estimate = ...010_000 -> 20s left
    });
    expect(secBehind).toBe(20);

    // Client clock is 1,500ms ahead of server (-1500ms offset)
    const secAhead = computeServerRemainingSeconds({
      phase: 'playing',
      turnEndsAt: serverTurnEndsAt,
      pausedRemainingMs: null,
      isValidating: false,
      clockOffsetMs: -1500,
      nowMs: 1_700_000_026_000, // server now estimate = ...024_500 -> 5.5s -> 6s
    });
    expect(secAhead).toBe(6);

    // Frozen cleanly during AI validation
    const secValidating = computeServerRemainingSeconds({
      phase: 'playing',
      turnEndsAt: null,
      pausedRemainingMs: 11_400,
      isValidating: true,
      clockOffsetMs: 0,
      nowMs: 1_700_000_999_000,
    });
    expect(secValidating).toBe(12);

    // Outside playing phase (roulette / lobby / finished) always returns 30
    expect(
      computeServerRemainingSeconds({
        phase: 'roulette',
        turnEndsAt: null,
        pausedRemainingMs: null,
        isValidating: false,
        clockOffsetMs: 0,
        nowMs: 1_700_000_000_000,
      })
    ).toBe(30);

    // Simulating 300 polls at 100ms over 30s only changes displayed second 30 times (-90%)
    let transitions = 0;
    let prevSec = 30;
    for (let i = 1; i <= 300; i += 1) {
      const s = computeServerRemainingSeconds({
        phase: 'playing',
        turnEndsAt: 30_000,
        pausedRemainingMs: null,
        isValidating: false,
        clockOffsetMs: 0,
        nowMs: i * 100,
      });
      if (s !== prevSec) {
        transitions += 1;
        prevSec = s;
      }
    }
    expect(transitions).toBe(30);
    expect(prevSec).toBe(0);
  });
});

describe('Lote 2B — Single-Instance TowerVisual Breakpoint Controller', () => {
  it('shares one native matchMedia listener across subscribers, responds to resize, and removes listener on unmount', () => {
    let matches = true;
    const changeListeners = new Set<(e: MediaQueryListEvent) => void>();
    const addSpy = vi.fn((_type: 'change', cb: (e: MediaQueryListEvent) => void) => {
      changeListeners.add(cb);
    });
    const removeSpy = vi.fn((_type: 'change', cb: (e: MediaQueryListEvent) => void) => {
      changeListeners.delete(cb);
    });

    const mockMql: MediaQueryListLike = {
      get matches() {
        return matches;
      },
      addEventListener: addSpy,
      removeEventListener: removeSpy,
    };

    const controller = createMediaQueryController(
      DESKTOP_LG_MEDIA_QUERY,
      () => mockMql
    );

    expect(controller.getSnapshot()).toBe(true);
    expect(controller.hasActiveMediaListener()).toBe(false);

    const subA = vi.fn();
    const subB = vi.fn();
    const unsubA = controller.subscribe(subA);
    const unsubB = controller.subscribe(subB);

    // Only ONE native listener attached despite 2 subscribers
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(controller.getSubscriberCount()).toBe(2);
    expect(controller.hasActiveMediaListener()).toBe(true);

    // Resize below 1024px (mobile horizontal tower)
    matches = false;
    for (const cb of changeListeners) {
      cb({ matches: false } as MediaQueryListEvent);
    }
    expect(controller.getSnapshot()).toBe(false);
    expect(subA).toHaveBeenCalledTimes(1);
    expect(subB).toHaveBeenCalledTimes(1);

    // Resize back to desktop (>= 1024px)
    matches = true;
    for (const cb of changeListeners) {
      cb({ matches: true } as MediaQueryListEvent);
    }
    expect(controller.getSnapshot()).toBe(true);
    expect(subA).toHaveBeenCalledTimes(2);
    expect(subB).toHaveBeenCalledTimes(2);

    // Unmounting first subscriber keeps native listener alive for second
    unsubA();
    expect(removeSpy).toHaveBeenCalledTimes(0);
    expect(controller.hasActiveMediaListener()).toBe(true);

    // Unmounting last subscriber cleans up native listener completely
    unsubB();
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(controller.getSubscriberCount()).toBe(0);
    expect(controller.hasActiveMediaListener()).toBe(false);
    expect(changeListeners.size).toBe(0);
  });
});

describe('Lote 2B — Architecture & Non-Regression Guards', () => {
  const playScreens = [
    'src/components/GamePlayScreen.tsx',
    'src/components/VersusPlayScreen.tsx',
    'src/components/SurvivalPlayScreen.tsx',
    'src/components/OnlineRoomScreen.tsx',
  ];

  it('removes high-frequency top-level timer state loops from all 4 gameplay screens', () => {
    for (const rel of playScreens) {
      const code = readSource(rel);
      expect(code).not.toContain('setTimeLeftMs');
      expect(code).not.toContain('setNowMs');
      expect(code).toContain('useIsDesktopLg');
      expect(code).toContain('{!isDesktopLg &&');
      expect(code).toContain('{isDesktopLg &&');
    }
  });

  it('memoizes TowerVisual and heavy pixel-art primitives and cleans up copy timeouts in OnlineRoomScreen', () => {
    expect(readSource('src/components/TowerVisual.tsx')).toContain(
      'React.memo(TowerVisualInner)'
    );
    expect(readSource('src/pixel/PixelSceneBackdrop.tsx')).toContain(
      'React.memo(PixelSceneBackdropInner)'
    );
    expect(readSource('src/pixel/PixelSprite.tsx')).toContain(
      'React.memo(PixelSpriteInner)'
    );
    expect(readSource('src/pixel/PixelIcons.tsx')).toContain(
      'React.memo(PixelIconInner)'
    );

    const onlineSrc = readSource('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain('copiedTimeoutRef');
    expect(onlineSrc).toContain('window.clearTimeout(copiedTimeoutRef.current)');
    expect(onlineSrc).toContain('displayedUsedAnswers');
    expect(onlineSrc).toContain('OnlineCountdownDisplay');
  });

  it('preserves Lote 2A Vite chunking configuration with Lote 2B shared modules in shared-ui', () => {
    const viteCfg = readSource('vite.config.ts');
    expect(viteCfg).toContain('CountdownDisplay');
    expect(viteCfg).toContain('useFloorCountdown');
    expect(viteCfg).toContain('useIsDesktopLg');
  });
});
