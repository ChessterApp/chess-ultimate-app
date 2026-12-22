// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import SnowToggle from '../SnowToggle';
import { SNOW_PREF_KEY, readSnowPref, takePendingBurst, writeSnowPref } from '@/lib/xmas';
import { act } from 'react';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/dashboard');
  takePendingBurst();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SnowToggle', () => {
  it('starts off, labelled, during the window', () => {
    render(<SnowToggle />);
    const btn = screen.getByTestId('snow-toggle');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('snowToggle');
    const icon = screen.getByTestId('snow-toggle-icon');
    expect(icon.className).toContain('text-sky-500');
    expect(icon.className).not.toContain('ring-2');
    expect(icon.querySelector('svg')).not.toBeNull();
  });

  it('tap turns snow on (saved, burst queued), second tap turns it off', () => {
    render(<SnowToggle />);
    const btn = screen.getByTestId('snow-toggle');
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('snow-toggle-icon').className).toContain('ring-2 ring-sky-400');
    expect(localStorage.getItem(SNOW_PREF_KEY)).toBe('on');
    expect(takePendingBurst()).not.toBeNull();
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(readSnowPref()).toBe(false);
    expect(takePendingBurst()).toBeNull();
  });

  it('shows the saved choice and follows changes made elsewhere', () => {
    localStorage.setItem(SNOW_PREF_KEY, 'on');
    render(<SnowToggle />);
    const btn = screen.getByTestId('snow-toggle');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    act(() => writeSnowPref(false));
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });

  it('is hidden outside the holiday window', () => {
    vi.setSystemTime(new Date(2027, 0, 8, 12));
    render(<SnowToggle />);
    expect(screen.queryByTestId('snow-toggle')).toBeNull();
  });

  it('is hidden by the ?xmas=off preview', () => {
    window.history.replaceState(null, '', '/dashboard?xmas=off');
    render(<SnowToggle />);
    expect(screen.queryByTestId('snow-toggle')).toBeNull();
  });
});
