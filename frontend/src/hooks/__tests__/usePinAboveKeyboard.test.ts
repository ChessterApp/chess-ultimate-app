// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import usePinAboveKeyboard from '../usePinAboveKeyboard';

// iPhone: 844px window, keyboard leaves 387px visible.
const INNER_HEIGHT = 844;
const VV_HEIGHT = 387;
const INPUT_HEIGHT = 60;

function mockVisualViewport() {
  const target = new EventTarget();
  const vv = Object.assign(target, { height: VV_HEIGHT, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  return vv;
}

let input: HTMLInputElement;
let scrollY = 0;
// Document position of the field: low on the page, under the keyboard.
const INPUT_DOC_TOP = 600;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: INNER_HEIGHT });
  scrollY = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  window.scrollTo = vi.fn((opts: ScrollToOptions | number) => {
    scrollY = typeof opts === 'number' ? opts : opts.top ?? 0;
  }) as unknown as typeof window.scrollTo;
  input = document.createElement('input');
  input.type = 'text';
  input.getBoundingClientRect = () => ({ top: INPUT_DOC_TOP - scrollY, height: INPUT_HEIGHT }) as DOMRect;
  document.body.appendChild(input);
});

afterEach(() => {
  cleanup();
  input.remove();
  vi.useRealTimers();
  delete (window as { visualViewport?: unknown }).visualViewport;
});

function setup(deps: unknown[] = ['']) {
  const ref = { current: input };
  return renderHook(({ d }) => usePinAboveKeyboard(ref, d), { initialProps: { d: deps } });
}

describe('usePinAboveKeyboard', () => {
  it('pins the focused field 12px below the visible top once the keyboard settles', () => {
    const vv = mockVisualViewport();
    const { result } = setup();
    expect(result.current.spacerPx).toBe(0);

    act(() => { input.focus(); });
    act(() => { vv.dispatchEvent(new Event('resize')); });
    expect(window.scrollTo).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(100); });

    expect(window.scrollTo).toHaveBeenCalledWith({ top: INPUT_DOC_TOP - 12 });
    const top = input.getBoundingClientRect().top;
    expect(top).toBeGreaterThanOrEqual(vv.offsetTop);
    expect(top).toBeLessThanOrEqual(vv.offsetTop + vv.height - INPUT_HEIGHT);
    expect(result.current.spacerPx).toBe(INNER_HEIGHT - VV_HEIGHT);
  });

  it('subtracts the visual viewport offset (iOS layout-relative rects)', () => {
    const vv = mockVisualViewport();
    vv.offsetTop = 100;
    setup();
    act(() => { input.focus(); });
    act(() => { vi.advanceTimersByTime(600); }); // fallback without any resize
    expect(window.scrollTo).toHaveBeenCalledWith({ top: INPUT_DOC_TOP - 100 - 12 });
  });

  it('drops the spacer and stops pinning on blur', () => {
    const vv = mockVisualViewport();
    const { result } = setup();
    act(() => { input.focus(); });
    expect(result.current.spacerPx).toBe(457);

    act(() => { input.blur(); });
    expect(result.current.spacerPx).toBe(0);
    act(() => {
      vv.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(1000);
    });
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('re-pins when deps change while focused', () => {
    mockVisualViewport();
    const { rerender } = setup(['ai']);
    act(() => { input.focus(); });
    act(() => { vi.advanceTimersByTime(600); });
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    scrollY = 0; // results list pushed the page around
    rerender({ d: ['aim'] });
    act(() => { vi.advanceTimersByTime(100); });
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: INPUT_DOC_TOP - 12 });
  });

  it('is a no-op without visualViewport (desktop)', () => {
    const { result } = setup();
    act(() => { input.focus(); });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(result.current.spacerPx).toBe(0);
  });
});
