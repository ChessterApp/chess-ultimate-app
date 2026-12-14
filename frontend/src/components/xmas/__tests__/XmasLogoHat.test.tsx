// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import XmasLogoHat, { XMAS_LOGO_HAT_SRC } from '../XmasLogoHat';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 12));
  sessionStorage.clear();
  window.history.replaceState(null, '', '/sign-in');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('XmasLogoHat', () => {
  it('defaults to the header mark fit', () => {
    render(<XmasLogoHat />);
    const hat = screen.getByTestId('xmas-logo-hat');
    expect(hat.getAttribute('src')).toBe(XMAS_LOGO_HAT_SRC);
    expect(hat.dataset.variant).toBe('mark');
  });

  it('sits the header hat on top of the badge', () => {
    render(<XmasLogoHat variant="badge" />);
    const hat = screen.getByTestId('xmas-logo-hat');
    expect(hat.getAttribute('src')).toBe(XMAS_LOGO_HAT_SRC);
    expect(hat.style.left).toBe('-16%');
    expect(hat.style.top).toBe('-42%');
    expect(hat.style.width).toBe('105%');
  });

  it('versions the hat asset so the cache-first SW serves the new file', () => {
    expect(XMAS_LOGO_HAT_SRC).toMatch(/-v\d+\.png$/);
  });

  it('hides outside the holiday window', () => {
    vi.setSystemTime(new Date(2027, 1, 1, 12));
    render(<XmasLogoHat variant="badge" />);
    expect(screen.queryByTestId('xmas-logo-hat')).toBeNull();
  });
});
