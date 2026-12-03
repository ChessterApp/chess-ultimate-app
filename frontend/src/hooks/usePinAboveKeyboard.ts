'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import useOnScreenKeyboard, { readOnScreenKeyboard } from '@/hooks/useOnScreenKeyboard';

// Gap kept between the top of the visible area and the field.
const PIN_GAP_PX = 12;
// visualViewport fires a burst of resize events while the keyboard animates;
// pin once they settle. Not on scroll: that would yank the page back whenever
// the user scrolls down the results.
const SETTLE_MS = 100;
// Some browsers never fire a final resize after focus — pin anyway.
const FALLBACK_MS = 600;

/**
 * Keeps a focused input just below the top of the visible area while the
 * on-screen keyboard is open, instead of relying on the browser's auto-scroll
 * (iOS leaves it under the keyboard). Re-pins whenever `deps` change, e.g. when
 * search results grow or shrink under the field.
 *
 * `spacerPx` is the keyboard height while pinned — pad the page by it so there
 * is always enough content to scroll the field up.
 */
export default function usePinAboveKeyboard(
  inputRef: RefObject<HTMLElement | null>,
  deps: unknown[],
): { spacerPx: number } {
  const keyboard = useOnScreenKeyboard();
  const [focused, setFocused] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const update = () => setFocused(!!inputRef.current && document.activeElement === inputRef.current);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    update();
    return () => {
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, [inputRef]);

  const pin = () => {
    const vv = window.visualViewport;
    const input = inputRef.current;
    if (!vv || !input || document.activeElement !== input || !readOnScreenKeyboard().open) return;
    const rect = input.getBoundingClientRect();
    window.scrollTo({ top: rect.top + window.scrollY - vv.offsetTop - PIN_GAP_PX });
  };
  const pinRef = useRef(pin);
  pinRef.current = pin;

  const schedulePin = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => pinRef.current(), SETTLE_MS);
  };

  useEffect(() => {
    const vv = window.visualViewport;
    if (!focused || !vv) return;
    vv.addEventListener('resize', schedulePin);
    const fallback = setTimeout(() => pinRef.current(), FALLBACK_MS);
    return () => {
      vv.removeEventListener('resize', schedulePin);
      clearTimeout(fallback);
      if (settleTimer.current) clearTimeout(settleTimer.current);
    };
  }, [focused]);

  useEffect(() => {
    if (focused) schedulePin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const spacerPx = focused && keyboard.open ? Math.max(0, window.innerHeight - keyboard.height) : 0;
  return { spacerPx };
}
