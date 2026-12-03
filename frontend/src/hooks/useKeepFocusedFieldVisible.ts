'use client';

import { useEffect } from 'react';
import { isEditable, readOnScreenKeyboard } from '@/hooks/useOnScreenKeyboard';

// Gap kept between the field and the top of the keyboard.
const EDGE_GAP_PX = 8;
// visualViewport fires a burst of resize events while the keyboard animates;
// check once they settle.
const SETTLE_MS = 100;
// Some browsers never fire a final resize after focus — check anyway.
const FALLBACK_MS = 600;

/**
 * App-wide: once the on-screen keyboard has opened, scrolls a focused field
 * that ended up under the keyboard (or above the visible area) back into view.
 * iOS doesn't shrink the layout viewport, so its own auto-scroll often leaves
 * the field covered. Re-checks on every keyboard resize while the field stays
 * focused (e.g. Android switching to the taller emoji keyboard).
 *
 * Screens that pin their own fields opt out with `data-keyboard-managed` on an
 * ancestor. Phones only.
 */
export default function useKeepFocusedFieldVisible(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let field: HTMLElement | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    const check = () => {
      if (!field || document.activeElement !== field) return;
      if (window.matchMedia?.('(min-width: 768px)').matches) return;
      if (!readOnScreenKeyboard().open) return;
      // getBoundingClientRect is layout-viewport relative; the visible area is
      // [offsetTop, offsetTop + height] — same math as usePinAboveKeyboard.
      const rect = field.getBoundingClientRect();
      if (rect.bottom > vv.offsetTop + vv.height - EDGE_GAP_PX || rect.top < vv.offsetTop) {
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };

    const scheduleCheck = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(check, SETTLE_MS);
    };

    const stop = () => {
      vv.removeEventListener('resize', scheduleCheck);
      clearTimeout(settleTimer);
      clearTimeout(fallbackTimer);
      field = null;
    };

    const onFocusIn = (e: FocusEvent) => {
      stop();
      const el = e.target;
      if (!(el instanceof HTMLElement) || !isEditable(el) || el.closest('[data-keyboard-managed]')) return;
      field = el;
      vv.addEventListener('resize', scheduleCheck);
      fallbackTimer = setTimeout(check, FALLBACK_MS);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', stop);
    return () => {
      stop();
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', stop);
    };
  }, []);
}
