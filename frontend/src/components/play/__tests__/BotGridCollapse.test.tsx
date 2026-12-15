/**
 * @vitest-environment jsdom
 *
 * Every roster group is a disclosure: the whole world banner toggles it.
 * First visit opens only the roster's first group (Empire coaches on
 * chess-empire, beginner on chesster.io); choices persist per device and
 * per tenant; the group holding the selected bot is always open.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const orgState = vi.hoisted(() => ({ slug: null as string | null }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ org: orgState.slug ? { slug: orgState.slug } : null, isWhiteLabel: !!orgState.slug }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string, values?: { count?: number }) =>
      values?.count !== undefined ? `${values.count} ${key}` : `bots.${key}`;
    t.has = (key: string) => key.startsWith('groupCount');
    return t;
  },
}));

vi.mock('next/font/google', () => ({
  Rubik: () => ({ style: { fontFamily: 'Rubik' }, variable: 'rubik', className: 'rubik' }),
  Nunito: () => ({ style: { fontFamily: 'Nunito' }, variable: 'nunito', className: 'nunito' }),
}));

vi.mock('../BotCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../BotCard')>()),
  default: ({ bot }: { bot: { id: string } }) => <div data-testid="bot-card" data-bot-id={bot.id} />,
}));

import BotGrid, { openGroupsStorageKey } from '../BotGrid';
import { getBotsByTier } from '@/data/bots';

const openState = (container: HTMLElement) =>
  Object.fromEntries(
    Array.from(container.querySelectorAll('[data-testid^="roster-toggle-"]')).map((el) => [
      el.getAttribute('data-testid')!.replace('roster-toggle-', ''),
      el.getAttribute('aria-expanded') === 'true',
    ]),
  );

const toggle = (container: HTMLElement, key: string) =>
  container.querySelector(`[data-testid="roster-toggle-${key}"]`) as HTMLElement;

beforeEach(() => {
  orgState.slug = null;
  window.localStorage.clear();
});

afterEach(cleanup);

describe('BotGrid collapsible groups', () => {
  it('chess-empire first visit: only the Empire coaches group is open', () => {
    orgState.slug = 'chess-empire';
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(openState(container)).toEqual({
      empireCoaches: true, beginner: false, intermediate: false, advanced: false, master: false,
    });
  });

  it('chesster.io first visit: only the beginner group is open', () => {
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(openState(container)).toEqual({
      beginner: true, intermediate: false, advanced: false, master: false,
    });
  });

  it('the banner is a real button wired to its panel', () => {
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    const btn = toggle(container, 'beginner');
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.closest('h2')).not.toBeNull();
    const panel = document.getElementById(btn.getAttribute('aria-controls')!);
    expect(panel).not.toBeNull();
    expect(panel!.querySelectorAll('[data-testid="bot-card"]')).toHaveLength(getBotsByTier('beginner').length);
  });

  it('tapping a banner opens and closes its group', () => {
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    fireEvent.click(toggle(container, 'advanced'));
    expect(openState(container).advanced).toBe(true);
    fireEvent.click(toggle(container, 'beginner'));
    expect(openState(container).beginner).toBe(false);
    fireEvent.click(toggle(container, 'advanced'));
    expect(openState(container).advanced).toBe(false);
  });

  it('remembers choices per tenant across visits', () => {
    const first = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    fireEvent.click(toggle(first.container, 'master'));
    fireEvent.click(toggle(first.container, 'beginner'));
    expect(JSON.parse(window.localStorage.getItem(openGroupsStorageKey('chesster'))!)).toEqual(['master']);
    first.unmount();

    const again = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(openState(again.container)).toEqual({
      beginner: false, intermediate: false, advanced: false, master: true,
    });
    again.unmount();

    // chess-empire keeps its own memory, so it still starts on its coaches.
    orgState.slug = 'chess-empire';
    const ce = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(openState(ce.container).empireCoaches).toBe(true);
    expect(openState(ce.container).master).toBe(false);
  });

  it('opens the group holding the selected bot', () => {
    const masterBot = getBotsByTier('master')[0];
    const { container, rerender } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(openState(container).master).toBe(false);
    act(() => {
      rerender(<BotGrid selectedBotId={masterBot.id} onSelectBot={() => {}} />);
    });
    expect(openState(container).master).toBe(true);
    expect(openState(container).beginner).toBe(true);
  });

  it('a closed banner still shows how many are inside', () => {
    orgState.slug = 'chess-empire';
    const { container } = render(<BotGrid selectedBotId={null} onSelectBot={() => {}} />);
    expect(container.querySelector('[data-testid="roster-count-empireCoaches"]')!.textContent).toBe('16 groupCountCoaches');
    expect(container.querySelector('[data-testid="roster-count-master"]')!.textContent).toBe(
      `${getBotsByTier('master').length} groupCount`,
    );
  });
});
