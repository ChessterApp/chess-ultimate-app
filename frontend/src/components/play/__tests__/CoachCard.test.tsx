/**
 * @vitest-environment jsdom
 *
 * Chess Empire coaches render a person-silhouette avatar, their translated
 * name and the Empire world backdrop — on the card and in the in-game avatar.
 * Chesster bots keep the pawn placeholder and their tier scenery.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';

import ru from '../../../../messages/ru.json';

// Translator backed by the real Russian `bots` messages.
vi.mock('next-intl', () => ({
  useTranslations: () => {
    const get = (key: string) =>
      key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ru.bots);
    const t = (key: string) => (get(key) as string | undefined) ?? key;
    t.has = (key: string) => typeof get(key) === 'string';
    return t;
  },
}));

vi.mock('next/font/google', () => ({
  Rubik: () => ({ style: { fontFamily: 'Rubik' }, variable: 'rubik', className: 'rubik' }),
  Nunito: () => ({ style: { fontFamily: 'Nunito' }, variable: 'nunito', className: 'nunito' }),
}));

import BotCard, { nameBannerFontSize } from '../BotCard';
import BotAvatar from '../BotAvatar';
import { BOTS } from '@/data/bots';
import { EMPIRE_COACHES } from '@/data/empireCoaches';

// A coach whose photo has not landed yet (all shipped coaches have photos), so
// the person silhouette shows. Coach 11's Russian name differs from the raw one.
const coach = { ...EMPIRE_COACHES[10], avatar: undefined, cardPhoto: undefined };
const ruName = (ru.bots as Record<string, { name: string }>)[coach.id].name;
// Chesster bot whose art has not landed yet (all shipped bots have avatars).
const apexBot = { ...BOTS[0], avatar: undefined };

afterEach(cleanup);

describe('Coach card', () => {
  it('renders the person avatar and the translated coach name', () => {
    render(<BotCard bot={coach} onClick={() => {}} />);
    expect(screen.getByTestId('person-silhouette')).toBeTruthy();
    expect(screen.getByText(ruName)).toBeTruthy();
    expect(screen.queryByText(coach.name)).toBeNull();
    expect(screen.queryByTestId('bot-placeholder')).toBeNull();
  });

  it('centers the name and sizes it to the longest word', () => {
    const zarina = EMPIRE_COACHES.find((c) => c.name === 'Zarina Skandyrovna')!;
    render(<BotCard bot={zarina} onClick={() => {}} />);
    expect(getComputedStyle(screen.getByText('Зарина Скандыровна')).textAlign).toBe('center');
    // "Скандыровна" is 11 letters → divisor 11 × 0.68; capped at 32px
    expect(nameBannerFontSize('Зарина Скандыровна')).toBe('min(32px, calc((100cqi - 32px) / 7.48))');
    expect(nameBannerFontSize('C.B.')).toBe('min(32px, calc((100cqi - 32px) / 2.72))');
  });

  it('paints the Chess Empire world scenery', () => {
    render(<BotCard bot={coach} onClick={() => {}} />);
    expect(screen.getByTestId('world-scenery').getAttribute('data-world')).toBe('empireCoaches');
  });

  it('chesster bots keep the pawn placeholder, raw name and tier scenery', () => {
    render(<BotCard bot={apexBot} onClick={() => {}} />);
    expect(screen.queryByTestId('person-silhouette')).toBeNull();
    expect(screen.getByTestId('bot-placeholder')).toBeTruthy();
    expect(screen.getByText(apexBot.name)).toBeTruthy();
    const scenery = screen.getByTestId('world-scenery');
    expect(scenery.getAttribute('data-world')).toBeNull();
    expect(scenery.getAttribute('data-tier')).toBe(apexBot.tier);
  });
});

describe('Coach in-game avatar', () => {
  it('draws the person silhouette instead of the emoji fallback', () => {
    render(<BotAvatar bot={coach} size={64} tint="#fff" deep="#000" />);
    expect(screen.getByTestId('person-silhouette')).toBeTruthy();
    expect(screen.queryByTestId('bot-avatar-fallback')).toBeNull();
  });
});
