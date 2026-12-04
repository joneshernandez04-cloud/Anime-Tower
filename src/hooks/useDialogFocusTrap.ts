import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Stack of currently open dialog elements so only the top-most dialog handles
// Escape, Tab trapping, and focus containment when modals overlap.
const activeDialogStack: HTMLElement[] = [];

function isElementFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[hidden], [inert]')) {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false;
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(isElementFocusable);
}

interface BackgroundState {
  el: HTMLElement;
  hadInert: boolean;
  prevAriaHidden: string | null;
}

function disableBackgroundOutside(dialogEl: HTMLElement): BackgroundState[] {
  const modified: BackgroundState[] = [];
  let current: HTMLElement | null = dialogEl;

  while (current && current !== document.body && current.parentElement) {
    const parent: HTMLElement = current.parentElement;
    for (const child of Array.from(parent.children)) {
      if (child === current || !(child instanceof HTMLElement)) continue;
      const tag = child.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'NOSCRIPT') {
        continue;
      }

      const hadInert = child.hasAttribute('inert');
      const prevAriaHidden = child.getAttribute('aria-hidden');

      if (!hadInert) {
        child.setAttribute('inert', '');
      }
      if (prevAriaHidden !== 'true') {
        child.setAttribute('aria-hidden', 'true');
      }

      modified.push({ el: child, hadInert, prevAriaHidden });
    }
    current = parent;
  }

  return modified;
}

function restoreBackground(states: BackgroundState[]): void {
  for (let i = states.length - 1; i >= 0; i -= 1) {
    const { el, hadInert, prevAriaHidden } = states[i];
    if (!hadInert) {
      el.removeAttribute('inert');
    }
    if (prevAriaHidden === null) {
      el.removeAttribute('aria-hidden');
    } else {
      el.setAttribute('aria-hidden', prevAriaHidden);
    }
  }
}

export interface UseDialogFocusTrapOptions {
  isOpen: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onClose?: () => void;
  restoreFocus?: boolean;
}

/**
 * WCAG 2.2 dialog focus manager:
 * - Moves initial focus inside the dialog container when opened.
 * - Traps Tab and Shift+Tab inside the dialog.
 * - Marks background DOM siblings inert + aria-hidden while open.
 * - Closes on Escape (if `onClose` is provided).
 * - Restores focus to the triggering element on close.
 */
export function useDialogFocusTrap({
  isOpen,
  containerRef,
  onClose,
  restoreFocus = true,
}: UseDialogFocusTrapOptions): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const dialogEl = containerRef.current;
    if (!dialogEl) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    activeDialogStack.push(dialogEl);
    const backgroundStates = disableBackgroundOutside(dialogEl);

    // Move initial focus inside dialog unless focus is already inside it
    const activeNow = document.activeElement;
    if (!activeNow || !dialogEl.contains(activeNow)) {
      const focusables = getFocusableElements(dialogEl);
      const target = focusables[0] ?? dialogEl;
      target.focus({ preventScroll: true });
    }

    const isTopMost = () =>
      activeDialogStack.length > 0 &&
      activeDialogStack[activeDialogStack.length - 1] === dialogEl;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTopMost()) return;

      if (e.key === 'Escape' && onCloseRef.current) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(dialogEl);
      if (focusables.length === 0) {
        e.preventDefault();
        dialogEl.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const currentActive = document.activeElement;

      if (e.shiftKey) {
        if (
          !currentActive ||
          !dialogEl.contains(currentActive) ||
          currentActive === first ||
          currentActive === dialogEl
        ) {
          e.preventDefault();
          last.focus();
        }
      } else if (
        !currentActive ||
        !dialogEl.contains(currentActive) ||
        currentActive === last
      ) {
        e.preventDefault();
        first.focus();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isTopMost()) return;
      const target = e.target;
      if (target instanceof Node && !dialogEl.contains(target)) {
        const focusables = getFocusableElements(dialogEl);
        (focusables[0] ?? dialogEl).focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn);

      const idx = activeDialogStack.lastIndexOf(dialogEl);
      if (idx !== -1) {
        activeDialogStack.splice(idx, 1);
      }

      restoreBackground(backgroundStates);

      if (restoreFocus && previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen, containerRef, restoreFocus]);
}
