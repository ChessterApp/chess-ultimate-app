'use client';

import { useEffect } from 'react';
import useOnScreenKeyboard, { type OnScreenKeyboard } from '@/hooks/useOnScreenKeyboard';

export interface SheetOffsets {
  open: boolean;
  /** Distance from the layout bottom to the top of the keyboard, in CSS pixels. */
  bottom: number;
  /** Tallest the sheet may be and still fit above the keyboard. */
  maxHeight: number | undefined;
}

// Gap kept between the top of the visible area and the sheet.
const TOP_GAP_PX = 8;
// The sheet has just moved up / shrunk; let it lay out before scrolling.
const SCROLL_DELAY_MS = 50;

export function sheetOffsets(innerHeight: number, kb: OnScreenKeyboard): SheetOffsets {
  if (!kb.open) return { open: false, bottom: 0, maxHeight: undefined };
  return {
    open: true,
    bottom: Math.max(0, innerHeight - (kb.top + kb.height)),
    maxHeight: Math.max(0, kb.height - TOP_GAP_PX),
  };
}

/**
 * Where a `position: fixed; bottom: 0` sheet must sit to stay above the
 * on-screen keyboard. iOS Safari / Android Chrome only shrink the visual
 * viewport, so such a sheet otherwise stays anchored under the keyboard.
 *
 * Sheets using it mark their panel `data-keyboard-sheet` (and
 * `data-keyboard-managed` to opt out of the global scroll-into-view); the
 * focused field inside is scrolled into view once the sheet has moved.
 */
export default function useSheetAboveKeyboard(): SheetOffsets {
  const kb = useOnScreenKeyboard();

  useEffect(() => {
    if (!kb.open) return;
    const timer = setTimeout(() => {
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.closest('[data-keyboard-sheet]')) {
        el.scrollIntoView({ block: 'nearest' });
      }
    }, SCROLL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [kb.open]);

  return sheetOffsets(typeof window === 'undefined' ? 0 : window.innerHeight, kb);
}
