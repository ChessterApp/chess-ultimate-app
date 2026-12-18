// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../../messages/en.json';
import PatternCard from '../PatternCard';
import type { CardLang, PatternCard as Card } from '../types';
import { card, quoteCard } from './fixtures';

afterEach(cleanup);

function renderCard(c: Card, lang: CardLang = 'en') {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PatternCard card={c} lang={lang} />
    </NextIntlClientProvider>,
  );
}

const front = (el: HTMLElement) => el.querySelector('[id$="-f"]') as HTMLElement;
const back = (el: HTMLElement) => el.querySelector('[id$="-b"]') as HTMLElement;

describe('PatternCard', () => {
  it.each(['en', 'ru', 'kk'] as const)('renders title, code and level in %s', (lang) => {
    renderCard(card('A1·3', 'gold'), lang);
    const el = screen.getByTestId('pattern-card');
    const f = within(front(el));
    expect(f.getByText(`A1·3 ${lang.toUpperCase()}`)).toBeTruthy();
    expect(f.getByText(`Cat-${lang}`)).toBeTruthy();
    // Code: group large, ·n small.
    expect(front(el).textContent).toContain('A1·3');
    expect(front(el).querySelector('small')?.textContent).toBe('·3');
    expect(f.getByRole('img', { name: 'Gold' })).toBeTruthy();
    expect(el.dataset.level).toBe('gold');
    expect(within(back(el)).getByText(`Idea-${lang}`)).toBeTruthy();
  });

  it('flips on click', () => {
    renderCard(card('A1·1', 'ivory'));
    const el = screen.getByTestId('pattern-card');
    expect(el.getAttribute('aria-pressed')).toBe('false');
    expect(front(el).getAttribute('aria-hidden')).toBe('false');
    fireEvent.click(el);
    expect(el.getAttribute('aria-pressed')).toBe('true');
    expect(el.dataset.flipped).toBe('true');
    expect(el.getAttribute('aria-label')).toContain('Back side');
    expect(back(el).getAttribute('aria-hidden')).toBe('false');
    fireEvent.click(el);
    expect(el.getAttribute('aria-pressed')).toBe('false');
  });

  it('flips with Enter and Space and is focusable', () => {
    renderCard(card('A1·1', 'ivory'));
    const el = screen.getByTestId('pattern-card');
    expect(el.tabIndex).toBe(0);
    fireEvent.keyDown(el, { key: 'Enter' });
    expect(el.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(el, { key: ' ' });
    expect(el.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(el, { key: 'a' });
    expect(el.getAttribute('aria-pressed')).toBe('false');
  });

  it('draws the board with arrows and marked squares on the back', () => {
    renderCard(card('A1·1', 'ivory'));
    const b = back(screen.getByTestId('pattern-card'));
    expect(within(b).getByTestId('card-board')).toBeTruthy();
    expect(within(b).getAllByTestId('card-arrow')).toHaveLength(1);
    expect(within(b).getAllByTestId('card-mark')).toHaveLength(1);
    expect(b.querySelectorAll('image')).toHaveLength(32);
    expect(within(b).queryByTestId('card-quote')).toBeNull();
  });

  it('a board-less card shows its quote and no board', () => {
    renderCard(quoteCard('D4·1'), 'ru');
    const b = back(screen.getByTestId('pattern-card'));
    expect(within(b).getByTestId('card-quote').textContent).toContain('Quote-ru');
    expect(within(b).queryByTestId('card-board')).toBeNull();
  });
});
