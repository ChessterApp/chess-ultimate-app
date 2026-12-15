/**
 * @vitest-environment jsdom
 *
 * BotGrid renders the active tenant's roster: chesster.io keeps the legacy 16
 * bots in tier order; Chess Empire puts its 16 coaches on top of the same 16.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { cleanup, render } from '@testing-library/react';

const orgState = vi.hoisted(() => ({ slug: null as string | null }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ org: orgState.slug ? { slug: orgState.slug } : null, isWhiteLabel: !!orgState.slug }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string) => `bots.${key}`;
    t.has = () => false;
    return t;
  },
}));

vi.mock('next/font/google', () => ({
  Rubik: () => ({ style: { fontFamily: 'Rubik' }, variable: 'rubik', className: 'rubik' }),
  Nunito: () => ({ style: { fontFamily: 'Nunito' }, variable: 'nunito', className: 'nunito' }),
}));

vi.mock('../BotCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../BotCard')>()),
  default: ({ bot, nameFontSize }: { bot: { id: string }; nameFontSize?: string }) => (
    <div data-testid="bot-card" data-bot-id={bot.id} data-name-size={nameFontSize} />
  ),
}));

import BotGrid from '../BotGrid';
import { BOTS, TIER_LABELS } from '@/data/bots';
import { EMPIRE_COACHES } from '@/data/empireCoaches';

const LEGACY_IDS = BOTS.map((b) => b.id);
const COACH_IDS = EMPIRE_COACHES.map((b) => b.id);

const renderedIds = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-testid="bot-card"]')).map((el) =>
    el.getAttribute('data-bot-id'),
  );

const sectionKeys = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-testid^="roster-section-"]')).map((el) =>
    el.getAttribute('data-testid')!.replace('roster-section-', ''),
  );

beforeEach(() => {
  orgState.slug = null;
});

afterEach(cleanup);

describe('BotGrid roster', () => {
  it('chesster.io: renders the 16 legacy bots in the 4 tier sections, unchanged', () => {
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(renderedIds(container)).toEqual(LEGACY_IDS);
    expect(LEGACY_IDS).toHaveLength(16);
    expect(sectionKeys(container)).toEqual(['beginner', 'intermediate', 'advanced', 'master']);
    expect(container.textContent).not.toContain('worlds.empireCoaches');
  });

  it('other white-label orgs get the Chesster roster', () => {
    orgState.slug = 'some-school';
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(renderedIds(container)).toEqual(LEGACY_IDS);
  });

  it('chess-empire: renders the 16 coaches first, then the 16 Chesster bots', () => {
    orgState.slug = 'chess-empire';
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(renderedIds(container)).toEqual([...COACH_IDS, ...LEGACY_IDS]);
    expect(COACH_IDS).toHaveLength(16);
    expect(sectionKeys(container)).toEqual([
      'empireCoaches', 'beginner', 'intermediate', 'advanced', 'master',
    ]);

    // The coach banner carries the Empire world name but no tier sub-label.
    const coaches = container.querySelector('[data-testid="roster-section-empireCoaches"]')!;
    expect(coaches.textContent).toContain('worlds.empireCoaches');
    for (const label of Object.values(TIER_LABELS)) {
      expect(coaches.textContent).not.toContain(label);
    }
  });

  it('every card in a section shares one name size (no bigger short names)', () => {
    orgState.slug = 'chess-empire';
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    const coaches = container.querySelector('[data-testid="roster-section-empireCoaches"]')!;
    const sizes = Array.from(coaches.querySelectorAll('[data-testid="bot-card"]')).map((el) =>
      el.getAttribute('data-name-size'),
    );
    expect(sizes).toHaveLength(COACH_IDS.length);
    expect(sizes[0]).toMatch(/^min\(32px/);
    expect(new Set(sizes).size).toBe(1);
  });
});
