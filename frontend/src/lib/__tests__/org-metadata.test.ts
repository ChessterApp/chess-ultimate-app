import { describe, it, expect } from 'vitest';
import {
  buildMetadata,
  CHESSTER_DEFAULT_METADATA,
  effectiveFaviconUrl,
  MAIN_FAVICON,
  TENANT_DEFAULT_FAVICON,
} from '../org-metadata';
import type { Metadata } from 'next';
import type { Organization } from '@/contexts/organization-types';

const iconOf = (meta: Metadata): string =>
  (meta.icons as { icon: string }).icon;

const TENANT_ORG: Organization = {
  id: 'org-uuid',
  slug: 'acme',
  name: 'Acme Chess',
  logoUrl: 'https://cdn.example.com/acme/logo.png',
  faviconUrl: 'https://cdn.example.com/acme/favicon.ico',
  primaryColor: '#ff5500',
  secondaryColor: '#ffffff',
  accentColor: '#000000',
  customCss: null,
  landingPageConfig: {},
  contactEmail: null,
  status: 'active',
  deletionRequestedAt: null,
};

describe('buildMetadata', () => {
  it('returns Chesster defaults byte-for-byte when org is null', () => {
    const meta = buildMetadata(null);
    expect(meta).toBe(CHESSTER_DEFAULT_METADATA);
    expect(meta.title).toBe('Chesster - AI-Powered Chess Training');
    expect(meta.description).toContain('Plug-and-play chess training');
    expect(meta.openGraph?.siteName).toBe('Chesster');
    expect(meta.twitter?.card).toBe('summary_large_image');
    expect((meta.other as Record<string, string>)['theme-color']).toBe('#8209a3ff');
  });

  it('builds title/description/OG/Twitter/theme-color from org', () => {
    const meta = buildMetadata(TENANT_ORG);
    expect(meta.title).toBe('Acme Chess — Chess Training');
    expect(meta.description).toContain('Acme Chess');
    expect(meta.openGraph?.title).toBe('Acme Chess — Chess Training');
    expect(meta.openGraph?.siteName).toBe('Acme Chess');
    const ogImages = meta.openGraph?.images as Array<{ url: string }>;
    expect(ogImages[0].url).toBe(TENANT_ORG.logoUrl);
    const twitterImages = meta.twitter?.images as string[];
    expect(twitterImages[0]).toBe(TENANT_ORG.logoUrl);
    expect((meta.other as Record<string, string>)['theme-color']).toBe('#ff5500');
  });

  it('uses the Chess Empire palette for theme-color on that theme, even without an org', () => {
    expect((buildMetadata(TENANT_ORG, 'chess-empire').other as Record<string, string>)['theme-color']).toBe('#5f192b');
    const fallback = buildMetadata(null, 'chess-empire');
    expect((fallback.other as Record<string, string>)['theme-color']).toBe('#5f192b');
    expect(fallback.title).toBe(CHESSTER_DEFAULT_METADATA.title);
    expect(buildMetadata(TENANT_ORG, 'chesster')).toEqual(buildMetadata(TENANT_ORG));
  });

  it('falls back to the neutral default OG image when the org has no logo', () => {
    const noLogo = { ...TENANT_ORG, logoUrl: null };
    const meta = buildMetadata(noLogo);
    const ogImages = meta.openGraph?.images as Array<{ url: string }>;
    expect(ogImages[0].url).toBe('/static/images/default-og.png');
  });

  it('keeps the "powered by Chesster" attribution in the tenant description', () => {
    const meta = buildMetadata(TENANT_ORG);
    expect(meta.description).toBe('Acme Chess — chess training powered by Chesster.');
  });

  it('uses the org slug as the tenant-specific keyword (no hardcoded chessempire)', () => {
    const meta = buildMetadata(TENANT_ORG);
    const keywords = meta.keywords as string[];
    expect(keywords).toContain('acme');
    expect(keywords).not.toContain('chessempire');
  });

  it('removes the chessempire keyword from the apex defaults too', () => {
    const keywords = CHESSTER_DEFAULT_METADATA.keywords as string[];
    expect(keywords).not.toContain('chessempire');
  });
});

describe('effectiveFaviconUrl', () => {
  it('prefers the org faviconUrl when set', () => {
    expect(effectiveFaviconUrl(TENANT_ORG)).toBe(TENANT_ORG.faviconUrl);
  });

  it('falls back to the org logoUrl when there is no faviconUrl', () => {
    const noFavicon = { ...TENANT_ORG, faviconUrl: null };
    expect(effectiveFaviconUrl(noFavicon)).toBe(TENANT_ORG.logoUrl);
  });

  it('prefers the logo mark over the full logo when there is no faviconUrl', () => {
    const withMark = {
      ...TENANT_ORG,
      faviconUrl: null,
      logoMarkUrl: 'https://cdn.example.com/acme/mark.png',
    };
    expect(effectiveFaviconUrl(withMark)).toBe('https://cdn.example.com/acme/mark.png');
  });

  it('still prefers an explicit faviconUrl over the logo mark', () => {
    const withMark = {
      ...TENANT_ORG,
      logoMarkUrl: 'https://cdn.example.com/acme/mark.png',
    };
    expect(effectiveFaviconUrl(withMark)).toBe(TENANT_ORG.faviconUrl);
  });

  it('falls back to logoUrl when a mark is present but empty/null', () => {
    const nullMark = { ...TENANT_ORG, faviconUrl: null, logoMarkUrl: null };
    expect(effectiveFaviconUrl(nullMark)).toBe(TENANT_ORG.logoUrl);
  });

  it('falls back to the neutral default when the org has neither favicon nor logo', () => {
    const bare = { ...TENANT_ORG, faviconUrl: null, logoUrl: null };
    expect(effectiveFaviconUrl(bare)).toBe(TENANT_DEFAULT_FAVICON);
  });

  it('uses the main-site favicon when there is no org', () => {
    expect(effectiveFaviconUrl(null)).toBe(MAIN_FAVICON);
  });
});

describe('buildMetadata icons', () => {
  it('sets the tenant favicon in built metadata', () => {
    const meta = buildMetadata(TENANT_ORG);
    expect(iconOf(meta)).toBe(TENANT_ORG.faviconUrl);
  });

  it('sets the logo as the icon when the tenant has no faviconUrl', () => {
    const noFavicon = { ...TENANT_ORG, faviconUrl: null };
    const meta = buildMetadata(noFavicon);
    expect(iconOf(meta)).toBe(TENANT_ORG.logoUrl);
  });

  it('points at the main-site favicon when org is null', () => {
    const meta = buildMetadata(null);
    expect(iconOf(meta)).toBe(MAIN_FAVICON);
  });
});
