import { useCallback, useEffect, useState, type RefObject } from 'react';

export interface VisualViewportLike {
  readonly height: number;
  readonly width: number;
  readonly offsetTop: number;
  addEventListener: (type: 'resize' | 'scroll', listener: () => void) => void;
  removeEventListener: (type: 'resize' | 'scroll', listener: () => void) => void;
}

export interface WindowViewportLike {
  readonly innerHeight: number;
  readonly innerWidth: number;
  readonly visualViewport?: VisualViewportLike | null;
  matchMedia?: (query: string) => { matches: boolean };
  addEventListener: (type: 'resize', listener: () => void) => void;
  removeEventListener: (type: 'resize', listener: () => void) => void;
}

export interface ViewportMetrics {
  visibleHeight: number;
  offsetTop: number;
  keyboardInset: number;
  isKeyboardOpen: boolean;
}

export interface VisualViewportController {
  getMetrics: () => ViewportMetrics;
  subscribe: (listener: (isKeyboardOpen: boolean) => void) => () => void;
  subscribeMetrics: (listener: (metrics: ViewportMetrics) => void) => () => void;
  getSubscriberCount: () => number;
  hasActiveListeners: () => boolean;
  recalculate: () => void;
}

export const KEYBOARD_OPEN_THRESHOLD_PX = 120;
export const DESKTOP_MIN_WIDTH_PX = 1024;
const ORIENTATION_WIDTH_DELTA_PX = 80;

export function isCoarsePointerDevice(win?: WindowViewportLike | null): boolean {
  const target =
    win ?? (typeof window !== 'undefined' ? (window as unknown as WindowViewportLike) : null);
  if (!target || typeof target.matchMedia !== 'function') {
    return false;
  }
  try {
    return target.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/**
 * Focuses an answer input automatically ONLY on fine-pointer (desktop/keyboard)
 * devices so mobile/tablet touch players are never forced into an unwanted
 * virtual keyboard popup when a turn or floor begins.
 */
export function focusAnswerInputIfDesktop(
  input: HTMLInputElement | null,
  win?: WindowViewportLike | null
): boolean {
  if (!input || isCoarsePointerDevice(win)) {
    return false;
  }
  input.focus();
  return true;
}

/**
 * Pure, testable visualViewport controller using a single shared native listener
 * pair (visualViewport resize+scroll, with window resize fallback when the API
 * is unavailable). Writes CSS variables directly to avoid React render thrashing
 * and only notifies React subscribers when `isKeyboardOpen` flips.
 */
export function createVisualViewportController(options?: {
  getWindow?: () => WindowViewportLike | null;
  applyCssVars?: (metrics: ViewportMetrics) => void;
  resetCssVars?: () => void;
}): VisualViewportController {
  const getWindow =
    options?.getWindow ??
    (() => (typeof window !== 'undefined' ? (window as unknown as WindowViewportLike) : null));

  const applyCssVars =
    options?.applyCssVars ??
    ((metrics: ViewportMetrics) => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      root.style.setProperty('--vv-height', `${metrics.visibleHeight}px`);
      root.style.setProperty('--vv-offset-top', `${metrics.offsetTop}px`);
      root.style.setProperty('--vv-keyboard-inset', `${metrics.keyboardInset}px`);
      if (metrics.isKeyboardOpen) {
        root.dataset.keyboardOpen = 'true';
      } else {
        delete root.dataset.keyboardOpen;
      }
    });

  const resetCssVars =
    options?.resetCssVars ??
    (() => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      root.style.removeProperty('--vv-height');
      root.style.removeProperty('--vv-offset-top');
      root.style.removeProperty('--vv-keyboard-inset');
      delete root.dataset.keyboardOpen;
    });

  const keyboardSubscribers = new Set<(isKeyboardOpen: boolean) => void>();
  const metricsSubscribers = new Set<(metrics: ViewportMetrics) => void>();

  let activeWindow: WindowViewportLike | null = null;
  let activeVv: VisualViewportLike | null = null;
  let listenersAttached = false;
  let baselineHeight = 0;
  let baselineWidth = 0;

  let currentMetrics: ViewportMetrics = {
    visibleHeight: 0,
    offsetTop: 0,
    keyboardInset: 0,
    isKeyboardOpen: false,
  };

  const computeMetrics = (): ViewportMetrics => {
    const win = getWindow();
    if (!win) {
      return {
        visibleHeight: 0,
        offsetTop: 0,
        keyboardInset: 0,
        isKeyboardOpen: false,
      };
    }

    const vv = win.visualViewport ?? null;
    const rawHeight = Math.max(0, Math.round(vv ? vv.height : win.innerHeight));
    const rawWidth = Math.max(0, Math.round(vv ? vv.width : win.innerWidth));
    const offsetTop = Math.max(0, Math.round(vv ? vv.offsetTop : 0));

    // Reset baseline when first measured or after orientation/width change.
    // Track strictly from rawHeight (visualViewport.height when available) so an
    // inflated layout window.innerHeight never poisons the mobile keyboard baseline.
    if (
      baselineHeight === 0 ||
      Math.abs(rawWidth - baselineWidth) >= ORIENTATION_WIDTH_DELTA_PX
    ) {
      baselineHeight = rawHeight;
      baselineWidth = rawWidth;
    } else if (rawHeight > baselineHeight) {
      baselineHeight = rawHeight;
    }

    const isMobileOrTouch =
      rawWidth < DESKTOP_MIN_WIDTH_PX || isCoarsePointerDevice(win);

    if (!isMobileOrTouch) {
      return {
        visibleHeight: rawHeight,
        offsetTop: 0,
        keyboardInset: 0,
        isKeyboardOpen: false,
      };
    }

    const rawInset = Math.max(0, baselineHeight - rawHeight - offsetTop);
    const isKeyboardOpen = rawInset >= KEYBOARD_OPEN_THRESHOLD_PX;
    const keyboardInset = isKeyboardOpen ? rawInset : 0;

    return {
      visibleHeight: rawHeight,
      offsetTop: isKeyboardOpen ? offsetTop : 0,
      keyboardInset,
      isKeyboardOpen,
    };
  };

  const handleViewportChange = () => {
    const prev = currentMetrics;
    const next = computeMetrics();
    const changed =
      next.visibleHeight !== prev.visibleHeight ||
      next.offsetTop !== prev.offsetTop ||
      next.keyboardInset !== prev.keyboardInset ||
      next.isKeyboardOpen !== prev.isKeyboardOpen;

    if (!changed) return;

    currentMetrics = next;
    applyCssVars(next);

    if (next.isKeyboardOpen !== prev.isKeyboardOpen) {
      for (const cb of Array.from(keyboardSubscribers)) {
        cb(next.isKeyboardOpen);
      }
    }

    for (const cb of Array.from(metricsSubscribers)) {
      cb(next);
    }
  };

  const attachListeners = () => {
    if (listenersAttached) return;
    const win = getWindow();
    if (!win) return;

    activeWindow = win;
    activeVv = win.visualViewport ?? null;
    baselineHeight = 0;
    baselineWidth = 0;

    if (activeVv) {
      activeVv.addEventListener('resize', handleViewportChange);
      activeVv.addEventListener('scroll', handleViewportChange);
    }
    win.addEventListener('resize', handleViewportChange);
    listenersAttached = true;

    currentMetrics = computeMetrics();
    applyCssVars(currentMetrics);
  };

  const detachListenersIfIdle = () => {
    if (
      !listenersAttached ||
      keyboardSubscribers.size > 0 ||
      metricsSubscribers.size > 0
    ) {
      return;
    }

    if (activeVv) {
      activeVv.removeEventListener('resize', handleViewportChange);
      activeVv.removeEventListener('scroll', handleViewportChange);
    }
    if (activeWindow) {
      activeWindow.removeEventListener('resize', handleViewportChange);
    }

    activeVv = null;
    activeWindow = null;
    listenersAttached = false;
    baselineHeight = 0;
    baselineWidth = 0;
    currentMetrics = {
      visibleHeight: 0,
      offsetTop: 0,
      keyboardInset: 0,
      isKeyboardOpen: false,
    };
    resetCssVars();
  };

  return {
    getMetrics: () => {
      if (!listenersAttached) {
        return computeMetrics();
      }
      return currentMetrics;
    },
    subscribe: (listener) => {
      keyboardSubscribers.add(listener);
      attachListeners();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        keyboardSubscribers.delete(listener);
        detachListenersIfIdle();
      };
    },
    subscribeMetrics: (listener) => {
      metricsSubscribers.add(listener);
      attachListeners();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        metricsSubscribers.delete(listener);
        detachListenersIfIdle();
      };
    },
    getSubscriberCount: () => keyboardSubscribers.size + metricsSubscribers.size,
    hasActiveListeners: () => listenersAttached,
    recalculate: handleViewportChange,
  };
}

const sharedController = createVisualViewportController();

export function getSharedVisualViewportController(): VisualViewportController {
  return sharedController;
}

/**
 * Gently scrolls a form container (containing both answer input and submit
 * button) into the active visual viewport when obstructed by a virtual keyboard.
 * Never alters desktop layouts and avoids abrupt jumps when already visible.
 */
export function scrollFormIntoVisibleViewport(
  element: HTMLElement | null
): void {
  if (!element || typeof window === 'undefined') return;
  const effectiveWidth = window.visualViewport
    ? window.visualViewport.width
    : window.innerWidth;
  if (effectiveWidth >= DESKTOP_MIN_WIDTH_PX && !isCoarsePointerDevice()) {
    return;
  }

  const vv = window.visualViewport;
  const visibleHeight = vv ? vv.height : window.innerHeight;
  const visibleTop = vv ? vv.offsetTop : 0;
  const visibleBottom = visibleTop + visibleHeight;
  const rect = element.getBoundingClientRect();

  const topSafeMargin = 68;
  const bottomSafeMargin = 14;

  const isClippedBottom = rect.bottom > visibleBottom - bottomSafeMargin;
  const isClippedTop = rect.top < visibleTop + topSafeMargin;

  if (!isClippedBottom && !isClippedTop) {
    return;
  }

  const reducedMotion =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';

  if (typeof window.scrollBy === 'function') {
    let deltaY = 0;
    if (isClippedBottom) {
      deltaY = rect.bottom - (visibleBottom - bottomSafeMargin);
      // Avoid pushing the top of the form off the visible top edge on very short screens
      const maxUpwardShift = Math.max(0, rect.top - (visibleTop + topSafeMargin));
      if (deltaY > maxUpwardShift && maxUpwardShift > 0) {
        deltaY = maxUpwardShift;
      }
    } else if (isClippedTop) {
      deltaY = rect.top - (visibleTop + topSafeMargin);
    }

    if (Math.abs(deltaY) >= 4) {
      window.scrollBy({ top: Math.round(deltaY), behavior });
      return;
    }
  }

  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', behavior });
  }
}

/**
 * Shared mobile keyboard & visualViewport hook for gameplay screens and modals.
 * - Shares a single DOM listener pair across all mounted consumers.
 * - Cleans up listeners completely on unmount.
 * - Only updates React state when `isKeyboardOpen` transitions.
 * - Keeps the referenced form (input + confirm button) visible above the keyboard.
 */
export function useMobileKeyboardViewport(
  formRef?: RefObject<HTMLElement | null>
): {
  isKeyboardOpen: boolean;
  keyboardInset: number;
  visibleHeight: number;
  offsetTop: number;
  ensureFormVisible: () => void;
} {
  const [metrics, setMetrics] = useState<ViewportMetrics>(
    () => sharedController.getMetrics()
  );

  const ensureFormVisible = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      scrollFormIntoVisibleViewport(formRef?.current ?? null);
    });
  }, [formRef]);

  useEffect(() => {
    setMetrics(sharedController.getMetrics());

    let settleTimeoutId: number | null = null;
    const unsubscribe = sharedController.subscribeMetrics((next) => {
      setMetrics(next);
      if (next.isKeyboardOpen && formRef?.current && typeof document !== 'undefined') {
        const activeEl = document.activeElement;
        if (activeEl && formRef.current.contains(activeEl)) {
          ensureFormVisible();
          if (settleTimeoutId !== null) {
            window.clearTimeout(settleTimeoutId);
          }
          settleTimeoutId = window.setTimeout(() => {
            settleTimeoutId = null;
            ensureFormVisible();
          }, 160);
        }
      }
    });

    return () => {
      if (settleTimeoutId !== null) {
        window.clearTimeout(settleTimeoutId);
      }
      unsubscribe();
    };
  }, [ensureFormVisible, formRef]);

  return {
    isKeyboardOpen: metrics.isKeyboardOpen,
    keyboardInset: metrics.keyboardInset,
    visibleHeight: metrics.visibleHeight,
    offsetTop: metrics.offsetTop,
    ensureFormVisible,
  };
}
