import { describe, it, expect } from 'vitest';
import { siteThemeFor } from '../site-theme';
import { BRAND_HEX, BRAND_META, CE_BRAND, brandFor } from '../brand';

describe('siteThemeFor', () => {
  it('themes the chess-empire host from the Host header alone (no org lookup needed)', () => {
    expect(siteThemeFor('chess-empire.chesster.io', null)).toBe('chess-empire');
    expect(siteThemeFor('Chess-Empire.chesster.io:443', null)).toBe('chess-empire');
    expect(siteThemeFor('staging-ce.chesster.io', null)).toBe('chess-empire');
  });

  it('themes Chess Empire on any host the middleware resolved to its org (custom domain, localhost?org=)', () => {
    expect(siteThemeFor('localhost:3101', 'chess-empire')).toBe('chess-empire');
    expect(siteThemeFor('chess.empire.kz', 'chess-empire')).toBe('chess-empire');
  });

  it('keeps Chesster everywhere else', () => {
    expect(siteThemeFor('chesster.io', null)).toBe('chesster');
    expect(siteThemeFor('www.chesster.io', null)).toBe('chesster');
    expect(siteThemeFor('staging.chesster.io', null)).toBe('chesster');
    expect(siteThemeFor('almatychess.chesster.io', 'almatychess')).toBe('chesster');
    expect(siteThemeFor('localhost:3000', null)).toBe('chesster');
    expect(siteThemeFor(null, null)).toBe('chesster');
  });
});

describe('brandFor', () => {
  it('returns the unchanged Chesster values for chesster', () => {
    expect(brandFor('chesster')).toEqual({
      primary: BRAND_HEX[600],
      meta: BRAND_META,
      background: '#ffffff',
      confetti: [BRAND_HEX[600], BRAND_HEX[700], BRAND_HEX[400], BRAND_HEX[200], '#ffffff'],
    });
  });

  it('returns burgundy for chess-empire', () => {
    expect(brandFor('chess-empire').primary).toBe('#5f192b');
    expect(brandFor('chess-empire').meta).toBe(CE_BRAND[600]);
  });
});
