import { describe, it, expect } from 'vitest'

/**
 * Every page ships plan prices picked by the visitor's country (root layout →
 * i18n/request.ts → org-prices.ts). A shared-cache header on a page route would
 * let a CDN serve one country's prices to another, so only static asset paths
 * may set `public` Cache-Control.
 */
describe('next.config headers', () => {
  it('sets no shared Cache-Control on page routes', async () => {
    const config = (await import('../../next.config')).default as {
      headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> | { source: string; headers: { key: string; value: string }[] }[]
    }
    const rules = await config.headers()
    const shared = rules.filter(r =>
      r.headers.some(h => h.key.toLowerCase() === 'cache-control' && /public|s-maxage/.test(h.value)),
    )
    expect(shared.map(r => r.source).sort()).toEqual([
      '/data/eco/:file*',
      '/maia3/:path*',
      '/manifest.webmanifest',
      '/ort/:path*',
      '/static/:path*',
      '/static/pieces/:path*',
    ])
  })
})
