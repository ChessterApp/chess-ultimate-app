import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';

/**
 * Tab labels must sit on ONE line at 320–390px in every locale (no
 * "База\nпартий" wrapping), and no two nav labels may read alike
 * ("Играть" next to "Игры").
 */
const src = readFileSync(join(__dirname, '..', 'BottomNavigation.tsx'), 'utf8');
const locales = { en, ru, kz } as const;
const TAB_KEYS = ['home', 'play', 'games', 'coach', 'learn'] as const;

describe('BottomNavigation label layout', () => {
  it('keeps every tab label on one centred line', () => {
    const labels = src.match(/<span className=\{?[`"]text-\[11px\][^>]*>/g) ?? [];
    expect(labels).toHaveLength(2); // normal + locked tab
    labels.forEach((l) => {
      expect(l).toContain('whitespace-nowrap');
      expect(l).toContain('text-center');
    });
  });

  it('uses equal-width, top-aligned tabs', () => {
    const tabs = src.match(/flex flex-col items-center [^"`$]*/g) ?? [];
    expect(tabs).toHaveLength(2);
    tabs.forEach((c) => {
      expect(c).toContain('justify-start');
      expect(c).toContain('flex-1');
      expect(c).toContain('min-w-0');
    });
  });
});

describe.each(Object.entries(locales))('nav labels (%s)', (_locale, m) => {
  it('has a short single-word-ish label for every tab', () => {
    for (const key of TAB_KEYS) {
      const label = m.tab[key];
      expect(label).toBeTruthy();
      // Fits a 64px tab at 11px semibold with clear gaps (measured at 320px:
      // 9 Cyrillic chars ≈ 60px; KZ "Мини-ойындар" at 82px ran into its neighbours).
      expect(label.length).toBeLessThanOrEqual(9);
      expect(label).not.toMatch(/\s/);
    }
  });

  it('gives Play and Games labels that do not read alike', () => {
    const stem = (s: string) => s.toLowerCase().slice(0, 3);
    expect(stem(m.tab.games)).not.toBe(stem(m.tab.play));
    expect(stem(m.navigation.games)).not.toBe(stem(m.navigation.playBot));
    expect(new Set(TAB_KEYS.map((k) => m.tab[k])).size).toBe(TAB_KEYS.length);
  });

  it('names the Games hub the same in the sidebar and page title, the tab a short form of it', () => {
    expect(m.gamesHub.title).toBe(m.navigation.games);
    expect(m.navigation.games.startsWith(m.tab.games)).toBe(true);
  });
});
