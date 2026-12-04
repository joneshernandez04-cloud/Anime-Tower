import { useSyncExternalStore } from 'react';

export const DESKTOP_LG_MEDIA_QUERY = '(min-width: 1024px)';

export interface MediaQueryListLike {
  matches: boolean;
  addEventListener?: (
    type: 'change',
    listener: (event: MediaQueryListEvent) => void
  ) => void;
  removeEventListener?: (
    type: 'change',
    listener: (event: MediaQueryListEvent) => void
  ) => void;
  addListener?: (listener: (event: MediaQueryListEvent) => void) => void;
  removeListener?: (listener: (event: MediaQueryListEvent) => void) => void;
}

export interface MediaQueryController {
  getSnapshot: () => boolean;
  subscribe: (listener: () => void) => () => void;
  getSubscriberCount: () => number;
  hasActiveMediaListener: () => boolean;
}

/**
 * Creates a reference-counted matchMedia controller that attaches at most ONE
 * native listener regardless of how many components subscribe, and removes it
 * automatically once the last subscriber unmounts.
 */
export function createMediaQueryController(
  query: string,
  matchMediaFn?: (q: string) => MediaQueryListLike
): MediaQueryController {
  const resolveMatchMedia = (): MediaQueryListLike | null => {
    if (matchMediaFn) {
      return matchMediaFn(query);
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia(query);
    }
    return null;
  };

  let mql: MediaQueryListLike | null = null;
  let currentMatches: boolean | null = null;
  const listeners = new Set<() => void>();
  let nativeAttached = false;

  const ensureMql = (): MediaQueryListLike | null => {
    if (!mql) {
      mql = resolveMatchMedia();
    }
    return mql;
  };

  const handleChange = (event?: MediaQueryListEvent) => {
    const activeMql = ensureMql();
    const nextMatches =
      typeof event?.matches === 'boolean'
        ? event.matches
        : (activeMql?.matches ?? true);
    if (currentMatches === nextMatches) return;
    currentMatches = nextMatches;
    for (const listener of listeners) {
      listener();
    }
  };

  const attachNative = () => {
    if (nativeAttached) return;
    const activeMql = ensureMql();
    if (!activeMql) return;
    if (typeof activeMql.addEventListener === 'function') {
      activeMql.addEventListener('change', handleChange);
      nativeAttached = true;
    } else if (typeof activeMql.addListener === 'function') {
      activeMql.addListener(handleChange);
      nativeAttached = true;
    }
  };

  const detachNative = () => {
    if (!nativeAttached || !mql) return;
    if (typeof mql.removeEventListener === 'function') {
      mql.removeEventListener('change', handleChange);
    } else if (typeof mql.removeListener === 'function') {
      mql.removeListener(handleChange);
    }
    nativeAttached = false;
  };

  const getSnapshot = (): boolean => {
    const activeMql = ensureMql();
    if (!activeMql) return true;
    currentMatches = activeMql.matches;
    return currentMatches;
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      attachNative();
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        detachNative();
      }
    };
  };

  return {
    getSnapshot,
    subscribe,
    getSubscriberCount: () => listeners.size,
    hasActiveMediaListener: () => nativeAttached,
  };
}

export const TABLET_SM_MEDIA_QUERY = '(min-width: 640px)';

const desktopLgController = createMediaQueryController(DESKTOP_LG_MEDIA_QUERY);
const smUpController = createMediaQueryController(TABLET_SM_MEDIA_QUERY);

const getServerSnapshot = () => true;

/**
 * Matches Tailwind's `lg:` breakpoint (`min-width: 1024px`) synchronously so
 * screens mount ONLY ONE responsive TowerVisual instance at a time instead of
 * keeping both horizontal (mobile) and vertical (desktop) trees alive in DOM.
 */
export function useIsDesktopLg(): boolean {
  return useSyncExternalStore(
    desktopLgController.subscribe,
    desktopLgController.getSnapshot,
    getServerSnapshot
  );
}

/**
 * Matches Tailwind's `sm:` breakpoint (`min-width: 640px`) synchronously so
 * results screens mount ONLY ONE responsive TowerVisual instance at a time
 * (vertical monument at sm+ OR horizontal bar below sm).
 */
export function useIsSmUp(): boolean {
  return useSyncExternalStore(
    smUpController.subscribe,
    smUpController.getSnapshot,
    getServerSnapshot
  );
}

