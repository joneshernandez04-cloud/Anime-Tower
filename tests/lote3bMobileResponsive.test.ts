import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createVisualViewportController,
  focusAnswerInputIfDesktop,
  isCoarsePointerDevice,
  KEYBOARD_OPEN_THRESHOLD_PX,
  type ViewportMetrics,
  type VisualViewportLike,
  type WindowViewportLike,
} from '../src/hooks/useMobileKeyboardViewport';

function createMockViewportEnv(initial: {
  width: number;
  height: number;
  offsetTop?: number;
  coarsePointer?: boolean;
  withVisualViewport?: boolean;
}) {
  let width = initial.width;
  let height = initial.height;
  let vvHeight = initial.height;
  let vvWidth = initial.width;
  let vvOffsetTop = initial.offsetTop ?? 0;
  const coarsePointer = initial.coarsePointer ?? true;

  const vvListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<() => void>>();
  let vvAddCount = 0;
  let vvRemoveCount = 0;
  let winAddCount = 0;
  let winRemoveCount = 0;

  const visualViewport: VisualViewportLike | null =
    initial.withVisualViewport === false
      ? null
      : {
          get height() {
            return vvHeight;
          },
          get width() {
            return vvWidth;
          },
          get offsetTop() {
            return vvOffsetTop;
          },
          addEventListener(type, listener) {
            vvAddCount += 1;
            const set = vvListeners.get(type) ?? new Set();
            set.add(listener);
            vvListeners.set(type, set);
          },
          removeEventListener(type, listener) {
            vvRemoveCount += 1;
            vvListeners.get(type)?.delete(listener);
          },
        };

  const mockWindow: WindowViewportLike = {
    get innerWidth() {
      return width;
    },
    get innerHeight() {
      return height;
    },
    visualViewport,
    matchMedia: (query: string) => ({
      matches: query.includes('pointer: coarse') ? coarsePointer : false,
    }),
    addEventListener(type, listener) {
      winAddCount += 1;
      const set = winListeners.get(type) ?? new Set();
      set.add(listener);
      winListeners.set(type, set);
    },
    removeEventListener(type, listener) {
      winRemoveCount += 1;
      winListeners.get(type)?.delete(listener);
    },
  };

  return {
    mockWindow,
    setViewport(next: {
      width?: number;
      height?: number;
      vvWidth?: number;
      vvHeight?: number;
      vvOffsetTop?: number;
    }) {
      if (next.width !== undefined) width = next.width;
      if (next.height !== undefined) height = next.height;
      if (next.vvWidth !== undefined) vvWidth = next.vvWidth;
      if (next.vvHeight !== undefined) vvHeight = next.vvHeight;
      if (next.vvOffsetTop !== undefined) vvOffsetTop = next.vvOffsetTop;
    },
    emitVv(type: 'resize' | 'scroll') {
      for (const cb of Array.from(vvListeners.get(type) ?? [])) cb();
    },
    emitWinResize() {
      for (const cb of Array.from(winListeners.get('resize') ?? [])) cb();
    },
    getCounts: () => ({
      vvAddCount,
      vvRemoveCount,
      winAddCount,
      winRemoveCount,
      activeVvResize: vvListeners.get('resize')?.size ?? 0,
      activeVvScroll: vvListeners.get('scroll')?.size ?? 0,
      activeWinResize: winListeners.get('resize')?.size ?? 0,
    }),
  };
}

describe('Lote 3B · VisualViewport singleton controller & mobile keyboard ergonomics', () => {
  it('shares a single native listener pair across multiple subscribers and cleans up completely on last unmount', () => {
    const env = createMockViewportEnv({ width: 390, height: 844 });
    const applied: ViewportMetrics[] = [];
    const resetSpy = vi.fn();

    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: (m) => applied.push(m),
      resetCssVars: resetSpy,
    });

    const unsub1 = controller.subscribe(() => {});
    const unsub2 = controller.subscribe(() => {});
    const unsub3 = controller.subscribeMetrics(() => {});

    expect(controller.getSubscriberCount()).toBe(3);
    expect(controller.hasActiveListeners()).toBe(true);
    expect(env.getCounts()).toMatchObject({
      vvAddCount: 2, // 1 resize + 1 scroll
      winAddCount: 1,
      activeVvResize: 1,
      activeVvScroll: 1,
      activeWinResize: 1,
    });

    // Partial unmount keeps shared listener active
    unsub1();
    unsub2();
    expect(controller.getSubscriberCount()).toBe(1);
    expect(controller.hasActiveListeners()).toBe(true);
    expect(resetSpy).not.toHaveBeenCalled();

    // Idempotent duplicate unsubscribe does nothing
    unsub1();
    expect(controller.getSubscriberCount()).toBe(1);

    // Final unmount removes all native listeners and clears CSS variables
    unsub3();
    expect(controller.getSubscriberCount()).toBe(0);
    expect(controller.hasActiveListeners()).toBe(false);
    expect(env.getCounts()).toMatchObject({
      vvRemoveCount: 2,
      winRemoveCount: 1,
      activeVvResize: 0,
      activeVvScroll: 0,
      activeWinResize: 0,
    });
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(applied.length).toBeGreaterThanOrEqual(1);
  });

  it('detects virtual keyboard open/close without firing redundant React updates on minor height jitter', () => {
    const env = createMockViewportEnv({ width: 375, height: 667 });
    const applied: ViewportMetrics[] = [];
    const reactNotifications: boolean[] = [];

    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: (m) => applied.push(m),
      resetCssVars: () => {},
    });

    const unsub = controller.subscribe((open) => reactNotifications.push(open));

    // Minor mobile address bar hide/show (< KEYBOARD_OPEN_THRESHOLD_PX) must NOT flag keyboard open
    env.setViewport({ vvHeight: 667 - (KEYBOARD_OPEN_THRESHOLD_PX - 30) });
    env.emitVv('resize');
    expect(controller.getMetrics().isKeyboardOpen).toBe(false);
    expect(controller.getMetrics().keyboardInset).toBe(0);
    expect(reactNotifications).toEqual([]);

    // Virtual keyboard opens (300px tall)
    env.setViewport({ vvHeight: 367, vvOffsetTop: 0 });
    env.emitVv('resize');
    expect(controller.getMetrics()).toEqual({
      visibleHeight: 367,
      offsetTop: 0,
      keyboardInset: 300,
      isKeyboardOpen: true,
    });
    expect(reactNotifications).toEqual([true]);

    // Subsequent visualViewport scroll/jitter while keyboard stays open updates CSS vars
    // WITHOUT triggering another React boolean state update
    env.setViewport({ vvHeight: 355, vvOffsetTop: 12 });
    env.emitVv('scroll');
    expect(controller.getMetrics()).toEqual({
      visibleHeight: 355,
      offsetTop: 12,
      keyboardInset: 300,
      isKeyboardOpen: true,
    });
    expect(reactNotifications).toEqual([true]);

    // Virtual keyboard closes
    env.setViewport({ vvHeight: 667, vvOffsetTop: 0 });
    env.emitVv('resize');
    expect(controller.getMetrics().isKeyboardOpen).toBe(false);
    expect(controller.getMetrics().keyboardInset).toBe(0);
    expect(reactNotifications).toEqual([true, false]);
    expect(applied.length).toBeGreaterThanOrEqual(4);

    unsub();
  });

  it('resets baseline cleanly across portrait-to-landscape orientation switches', () => {
    const env = createMockViewportEnv({ width: 375, height: 667 });
    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: () => {},
      resetCssVars: () => {},
    });

    const unsub = controller.subscribe(() => {});

    // Rotate to landscape 667x375 — height dropped by 292px, width increased by 292px
    env.setViewport({ width: 667, height: 375, vvWidth: 667, vvHeight: 375 });
    env.emitVv('resize');

    expect(controller.getMetrics()).toEqual({
      visibleHeight: 375,
      offsetTop: 0,
      keyboardInset: 0,
      isKeyboardOpen: false,
    });

    // Opening keyboard in landscape (180px keyboard -> 195px visible) still detects properly
    env.setViewport({ vvHeight: 195 });
    env.emitVv('resize');
    expect(controller.getMetrics().isKeyboardOpen).toBe(true);
    expect(controller.getMetrics().keyboardInset).toBe(180);

    unsub();
  });

  it('remains completely inert on desktop fine-pointer viewports (>= 1024px)', () => {
    const env = createMockViewportEnv({
      width: 1366,
      height: 768,
      coarsePointer: false,
    });
    const notifications: boolean[] = [];

    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: () => {},
      resetCssVars: () => {},
    });

    const unsub = controller.subscribe((open) => notifications.push(open));
    env.setViewport({ vvHeight: 500 });
    env.emitVv('resize');

    expect(controller.getMetrics().isKeyboardOpen).toBe(false);
    expect(controller.getMetrics().keyboardInset).toBe(0);
    expect(notifications).toEqual([]);

    unsub();
  });

  it('falls back safely to window resize when window.visualViewport is unavailable', () => {
    const env = createMockViewportEnv({
      width: 360,
      height: 640,
      withVisualViewport: false,
    });
    const notifications: boolean[] = [];

    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: () => {},
      resetCssVars: () => {},
    });

    const unsub = controller.subscribe((open) => notifications.push(open));
    expect(env.getCounts().activeWinResize).toBe(1);
    expect(env.getCounts().activeVvResize).toBe(0);

    // Some browsers shrink window.innerHeight when virtual keyboard opens without visualViewport
    env.setViewport({ height: 360 });
    env.emitWinResize();
    expect(controller.getMetrics().isKeyboardOpen).toBe(true);
    expect(controller.getMetrics().keyboardInset).toBe(280);
    expect(notifications).toEqual([true]);

    unsub();
    expect(env.getCounts().activeWinResize).toBe(0);
  });

  it('focusAnswerInputIfDesktop focuses only on fine-pointer desktop and avoids forced keyboard popup on touch devices', () => {
    const focusSpy = vi.fn();
    const fakeInput = { focus: focusSpy } as unknown as HTMLInputElement;

    const touchEnv = createMockViewportEnv({
      width: 390,
      height: 844,
      coarsePointer: true,
    });
    expect(isCoarsePointerDevice(touchEnv.mockWindow)).toBe(true);
    expect(focusAnswerInputIfDesktop(fakeInput, touchEnv.mockWindow)).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();

    const desktopEnv = createMockViewportEnv({
      width: 1440,
      height: 900,
      coarsePointer: false,
    });
    expect(isCoarsePointerDevice(desktopEnv.mockWindow)).toBe(false);
    expect(focusAnswerInputIfDesktop(fakeInput, desktopEnv.mockWindow)).toBe(true);
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('ignores inflated layout window.innerHeight when visualViewport is present so keyboard inset stays accurate on open and close', () => {
    const env = createMockViewportEnv({
      width: 375,
      height: 1744, // Inflated layout innerHeight observed under mobile viewport scaling
      coarsePointer: true,
    });
    // Real visualViewport starts at 375x667
    env.setViewport({ vvWidth: 375, vvHeight: 667, vvOffsetTop: 0 });

    const controller = createVisualViewportController({
      getWindow: () => env.mockWindow,
      applyCssVars: () => {},
      resetCssVars: () => {},
    });

    const unsub = controller.subscribe(() => {});
    // Initial state must NOT treat 1744 - 667 as an open keyboard
    expect(controller.getMetrics()).toEqual({
      visibleHeight: 667,
      offsetTop: 0,
      keyboardInset: 0,
      isKeyboardOpen: false,
    });

    // Virtual keyboard opens (300px tall -> 367px visible)
    env.setViewport({ vvHeight: 367, vvOffsetTop: 0 });
    env.emitVv('resize');
    expect(controller.getMetrics()).toEqual({
      visibleHeight: 367,
      offsetTop: 0,
      keyboardInset: 300,
      isKeyboardOpen: true,
    });

    // Virtual keyboard closes cleanly back to 667px
    env.setViewport({ vvHeight: 667, vvOffsetTop: 0 });
    env.emitVv('resize');
    expect(controller.getMetrics()).toEqual({
      visibleHeight: 667,
      offsetTop: 0,
      keyboardInset: 0,
      isKeyboardOpen: false,
    });

    unsub();
  });
});

describe('Lote 3B · Structural mobile responsive & touch ergonomics invariants', () => {
  const gameplayFiles = [
    'src/components/GamePlayScreen.tsx',
    'src/components/VersusPlayScreen.tsx',
    'src/components/SurvivalPlayScreen.tsx',
    'src/components/OnlineRoomScreen.tsx',
  ];

  it('wires useMobileKeyboardViewport, focusAnswerInputIfDesktop, enterKeyHint, and dynamic viewport classes across all 4 gameplay screens', () => {
    for (const relPath of gameplayFiles) {
      const source = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(source, `${relPath} must use useMobileKeyboardViewport`).toContain(
        'useMobileKeyboardViewport('
      );
      expect(source, `${relPath} must use focusAnswerInputIfDesktop`).toContain(
        'focusAnswerInputIfDesktop('
      );
      expect(source, `${relPath} must set enterKeyHint="send"`).toContain(
        'enterKeyHint="send"'
      );
      expect(source, `${relPath} must bind onFocus={ensureFormVisible}`).toContain(
        'onFocus={ensureFormVisible}'
      );
      expect(source, `${relPath} must use app-screen-shell`).toContain(
        'app-screen-shell'
      );
      expect(source, `${relPath} must use keyboard-safe-main`).toContain(
        'keyboard-safe-main'
      );
    }
  });

  it('configures viewport-fit=cover, safe-area rules, touch-action: manipulation, hover guards, and accessible modal controls', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('viewport-fit=cover');

    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('touch-action: manipulation');
    expect(css).toContain('@media (hover: hover) and (pointer: fine)');
    expect(css).toContain('100dvh');
    expect(css).toContain('env(safe-area-inset-top');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('--vv-keyboard-inset');
    expect(css).toContain('.modal-viewport-overlay');

    const modals = readFileSync(
      resolve(process.cwd(), 'src/components/Modals.tsx'),
      'utf8'
    );
    expect(modals).toContain('useMobileKeyboardViewport()');
    expect(modals).toContain('modal-viewport-overlay');
    expect(modals).toContain('h-11 w-11');
    expect(modals).toContain('min-h-[44px]');
  });
});
