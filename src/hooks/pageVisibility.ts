export type PageVisibilityListener = (hidden: boolean) => void;

const listeners = new Set<PageVisibilityListener>();
let domListenerAttached = false;

export function isDocumentHidden(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.hidden);
}

function handleDocumentVisibilityChange(): void {
  const hidden = isDocumentHidden();
  for (const listener of Array.from(listeners)) {
    try {
      listener(hidden);
    } catch {
      // Isolate individual listener errors so other subscribers stay consistent
    }
  }
}

function ensureDomListener(): void {
  if (domListenerAttached || typeof document === 'undefined') return;
  domListenerAttached = true;
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange);
}

function teardownDomListenerIfIdle(): void {
  if (!domListenerAttached || listeners.size > 0 || typeof document === 'undefined') {
    return;
  }
  domListenerAttached = false;
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange);
}

/**
 * Registers a page visibility subscriber backed by a single shared
 * `document.visibilitychange` DOM listener. Automatically detaches the DOM
 * listener when the last subscriber unsubscribes to prevent listener leaks.
 */
export function subscribePageVisibility(
  listener: PageVisibilityListener
): () => void {
  listeners.add(listener);
  ensureDomListener();

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    listeners.delete(listener);
    teardownDomListenerIfIdle();
  };
}

export function getPageVisibilitySubscriberCount(): number {
  return listeners.size;
}

export function isPageVisibilityDomListenerAttached(): boolean {
  return domListenerAttached;
}
