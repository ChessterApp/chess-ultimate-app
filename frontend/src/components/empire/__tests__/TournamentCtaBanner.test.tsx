/**
 * @vitest-environment jsdom
 *
 * Tests for the Empire tournament registration CTA banner:
 *   - renders the localized title / subtitle / button copy
 *   - the whole card links to /tournaments
 *   - carries the expected data-testids
 *   - keeps its orange band + shimmer (not flattened into an S2 gold-line card)
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

import TournamentCtaBanner from '../TournamentCtaBanner';

afterEach(() => {
  cleanup();
});

describe('TournamentCtaBanner', () => {
  it('renders the title, subtitle, and button copy', () => {
    const { getByTestId } = render(<TournamentCtaBanner />);
    const root = getByTestId('empire-tournament-cta');
    expect(root.textContent).toContain('tournamentCtaTitle');
    expect(root.textContent).toContain('tournamentCtaSubtitle');
    expect(getByTestId('empire-tournament-cta-button').textContent).toContain(
      'tournamentCtaButton',
    );
  });

  it('links the whole card to /tournaments', () => {
    const { getByTestId } = render(<TournamentCtaBanner />);
    const root = getByTestId('empire-tournament-cta');
    expect(root.tagName).toBe('A');
    expect(root.getAttribute('href')).toBe('/tournaments');
  });

  it('passes through a className', () => {
    const { getByTestId } = render(<TournamentCtaBanner className="mt-4" />);
    expect(getByTestId('empire-tournament-cta').className).toContain('mt-4');
  });

  it('keeps the orange band and shimmer instead of the S2 gold-line card', () => {
    const { getByTestId, container } = render(<TournamentCtaBanner />);
    const root = getByTestId('empire-tournament-cta');
    expect(root.className).toContain('from-amber-500');
    expect(root.className).toContain('to-yellow-400');
    expect(root.hasAttribute('data-ce-card')).toBe(false);
    expect(container.querySelector('[data-ce-icon]')).toBeNull();
    expect(container.querySelector('.tournament-cta-shimmer')).not.toBeNull();
  });
});
