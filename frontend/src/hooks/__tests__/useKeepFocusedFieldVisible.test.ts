// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, cleanup, renderHook } from '@testing-library/react';
import useKeepFocusedFieldVisible from '../useKeepFocusedFieldVisible';

// iPhone: 844px window, keyboard leaves 387px visible.
const INNER_HEIGHT = 844;
const VV_HEIGHT = 387;

let vv: EventTarget & { height: number; offsetTop: number; scale: number };
let desktop = false;

function mockVisualViewport() {
  vv = Object.assign(new EventTarget(), { height: VV_HEIGHT, offsetTop: 0, scale: 1 });
  vi.spyOn(vv, 'addEventListener');
  vi.spyOn(vv, 'removeEventListener');
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
}

function makeField(top: number, bottom: number, parent: HTMLElement = document.body) {
  const input = document.createElement('input');
  input.type = 'text';
  input.getBoundingClientRect = () => ({ top, bottom, height: bottom - top }) as DOMRect;
  input.scrollIntoView = vi.fn();
  parent.appendChild(input);
  return input;
}

function focusAndSettle(input: HTMLElement) {
  act(() => { input.focus(); });
  act(() => { vv?.dispatchEvent(new Event('resize')); });
  act(() => { vi.advanceTimersByTime(700); });
}

beforeEach(() => {
  vi.useFakeTimers();
  desktop = false;
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: INNER_HEIGHT });
  window.matchMedia = vi.fn((q: string) => ({ matches: desktop && q.includes('min-width: 768px') })) as never;
  mockVisualViewport();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as { visualViewport?: unknown }).visualViewport;
});

describe('useKeepFocusedFieldVisible', () => {
  it('scrolls a field under the keyboard into view once it settles', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(560, 600);
    act(() => { input.focus(); });
    act(() => { vv.dispatchEvent(new Event('resize')); });
    expect(input.scrollIntoView).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(100); });
    expect(input.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
  });

  it('checks on the fallback timer when no resize arrives', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(560, 600);
    act(() => { input.focus(); });
    act(() => { vi.advanceTimersByTime(600); });
    expect(input.scrollIntoView).toHaveBeenCalled();
  });

  it('leaves an already visible field alone', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(100, 140);
    focusAndSettle(input);
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('re-checks on a later keyboard resize while the field stays focused', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(300, 340);
    focusAndSettle(input);
    expect(input.scrollIntoView).not.toHaveBeenCalled();
    // Taller (emoji) keyboard: field is now covered.
    vv.height = 300;
    act(() => { vv.dispatchEvent(new Event('resize')); });
    act(() => { vi.advanceTimersByTime(100); });
    expect(input.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('skips fields inside [data-keyboard-managed]', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-keyboard-managed', '');
    document.body.appendChild(wrapper);
    const input = makeField(560, 600, wrapper);
    focusAndSettle(input);
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing without visualViewport', () => {
    delete (window as { visualViewport?: unknown }).visualViewport;
    expect(() => renderHook(() => useKeepFocusedFieldVisible())).not.toThrow();
    const input = makeField(560, 600);
    act(() => { input.focus(); });
    act(() => { vi.advanceTimersByTime(700); });
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing on desktop', () => {
    desktop = true;
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(560, 600);
    focusAndSettle(input);
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('does nothing when the keyboard is not open', () => {
    vv.height = 800;
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(790, 830);
    focusAndSettle(input);
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('removes its listeners and timers on focusout', () => {
    renderHook(() => useKeepFocusedFieldVisible());
    const input = makeField(560, 600);
    act(() => { input.focus(); });
    expect(vv.addEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    const handler = (vv.addEventListener as ReturnType<typeof vi.fn>).mock.calls[0][1];
    act(() => { input.blur(); });
    expect(vv.removeEventListener).toHaveBeenCalledWith('resize', handler);
    act(() => { vi.advanceTimersByTime(700); });
    expect(input.scrollIntoView).not.toHaveBeenCalled();
  });

  it('removes its listeners on unmount', () => {
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useKeepFocusedFieldVisible());
    unmount();
    expect(remove).toHaveBeenCalledWith('focusin', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('focusout', expect.any(Function));
  });
});

describe('globals.css mobile field font size', () => {
  it('forces 16px fields on phones so iOS does not zoom on focus', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'app', 'globals.css'), 'utf-8');
    const rule = css.slice(css.lastIndexOf('@media (max-width: 767px)'));
    expect(rule).toContain('textarea, select, .MuiInputBase-input');
    expect(rule).toContain('font-size: max(16px, 1em) !important');
  });
});
