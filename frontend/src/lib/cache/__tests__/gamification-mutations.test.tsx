/**
 * @vitest-environment jsdom
 *
 * Each gamification mutation must leave no stale cached data behind: the
 * page's own view refetches and every other key the mutation affects is
 * marked stale (lib/cache/invalidation.ts).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

vi.mock('@/lib/feature-flags', () => ({ INSTANT_LOADING: false, COMPANION_ENABLED: true }))
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, userId: 'u1', getToken: async () => 'tok' }),
  useUser: () => ({ user: { imageUrl: '' } }),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (k: string) => k,
  useLocale: () => 'en',
}))
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND') } }))
vi.mock('@/components/gamification/Avatar', () => ({ Avatar: () => null }))
vi.mock('@/components/gamification/CelebrationOverlay', () => ({ AchievementCelebration: () => null }))
vi.mock('@/lib/analytics/events', () => ({ ANALYTICS_EVENTS: {}, track: vi.fn() }))
vi.mock('@/components/companion/EggChooser', () => ({
  default: ({ onChoose }: { onChoose: (s: string) => void }) => <button onClick={() => onChoose('fox')}>choose-egg</button>,
}))
vi.mock('@/components/companion/EggAnimation', () => ({ default: () => null }))
vi.mock('@/components/companion/CompetencyRing', () => ({ default: () => null }))
vi.mock('@/components/companion/CompanionAnimation', () => ({ default: () => null }))
vi.mock('@/components/companion/FoxReveal', () => ({ default: () => null }))
vi.mock('@/components/companion/WatchtowerPanel', () => ({ default: () => null }))
vi.mock('@/components/companion/DueReviewPanel', () => ({ default: () => null }))
vi.mock('@/components/companion/WeeklyGoalPanel', () => ({ default: () => null }))
vi.mock('@/components/companion/QuestStrip', () => ({ default: () => null }))

import { fetchQuery, fullKey, isFresh, setCacheUser } from '../queryCache'
import ShopPage from '@/app/shop/page'
import AvatarPage from '@/app/avatar/page'
import CoinsPage from '@/app/coins/page'
import CompanionPage from '@/app/companion/page'

const ITEM = {
  id: 'i1', sku: 'h1', slot: 'helmet', rarity: 'common', kind: 'cosmetic', price_coins: 5,
  name_ru: 'Шлем', name_kk: 'Дулыға', name_en: 'Helmet',
}

type Handler = (init?: RequestInit) => unknown
let routes: Record<string, Handler>
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const h = routes[url]
  if (!h) return new Response('{}', { status: 404 })
  return new Response(JSON.stringify(h(init)), { status: 200 })
})
const gets = (url: string) =>
  fetchMock.mock.calls.filter(([u, init]) => u === url && (!init?.method || init.method === 'GET')).length

/** Seed keys that no mounted view watches, so we can prove they go stale. */
async function seed(...keys: string[]) {
  for (const k of keys) await fetchQuery(fullKey('u1', k), async () => ({ seeded: k }))
  keys.forEach((k) => expect(isFresh(fullKey('u1', k), 60_000)).toBe(true))
}
const stale = (k: string) => !isFresh(fullKey('u1', k), 60_000)

beforeEach(() => {
  setCacheUser('u1')
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockClear()
})
afterEach(() => cleanup())

describe('mutation → cache invalidation (gamification)', () => {
  it('shop purchase refetches the shop and invalidates coins, inventory and profile', async () => {
    routes = {
      '/api/gamification/items': () => ({ balance: 10, slots: { helmet: [{ ...ITEM, owned: false, equipped: false, affordable: true }] }, loadout: {} }),
      '/api/gamification/shop/buy': () => ({ ok: true }),
    }
    await seed('gamification/coins', 'gamification/inventory', 'gamification/profile', 'gamification/legion')
    render(<ShopPage />)
    fireEvent.click(await screen.findByText(/shop\.buy/))
    await waitFor(() => expect(gets('/api/gamification/items')).toBe(2))
    expect(stale('gamification/coins')).toBe(true)
    expect(stale('gamification/inventory')).toBe(true)
    expect(stale('gamification/profile')).toBe(true)
    expect(stale('gamification/legion')).toBe(false)
  })

  it('avatar loadout change refetches the inventory and invalidates the profile', async () => {
    routes = {
      '/api/gamification/inventory': () => ({ items: [ITEM], loadout: {} }),
      '/api/gamification/loadout': () => ({ ok: true }),
    }
    await seed('gamification/profile', 'gamification/items')
    render(<AvatarPage />)
    fireEvent.click(await screen.findByText('shop.equip'))
    await waitFor(() => expect(gets('/api/gamification/inventory')).toBe(2))
    expect(stale('gamification/profile')).toBe(true)
    expect(stale('gamification/items')).toBe(true)
  })

  it('coins claim refetches the coins view and invalidates the profile', async () => {
    routes = {
      '/api/gamification/coins': () => ({ student_name: null, packages: [{ id: 'p1', coins: 100, price_kzt: 1000 }], purchases: [], providers: ['bank_transfer'] }),
      '/api/gamification/coins/instructions': () => ({
        instructions: { provider: 'bank_transfer', available: true, amountKzt: 1000, reference: 'R1', payUrl: null, qrValue: null, fields: [] },
      }),
      '/api/gamification/coins/claim': () => ({ ok: true }),
    }
    await seed('gamification/profile')
    render(<CoinsPage />)
    fireEvent.click(await screen.findByText('100'))
    fireEvent.click(await screen.findByText('purchase.iPaid'))
    await waitFor(() => expect(gets('/api/gamification/coins')).toBe(2))
    expect(stale('gamification/profile')).toBe(true)
  })

  it('companion egg choice refetches the companion view and invalidates all gamification keys', async () => {
    let chosen = false
    routes = {
      '/api/gamification/companion': () => ({
        companion: chosen ? { species: 'fox', name: null, stage: 'egg', hatched_at: null } : null,
        competencies: [],
        hatch_ready: false,
        hatch_progress: 0,
      }),
      '/api/gamification/companion/egg': () => {
        chosen = true
        return { ok: true }
      },
    }
    await seed('gamification/profile', 'gamification/coins')
    render(<CompanionPage />)
    fireEvent.click(await screen.findByText('choose-egg'))
    await waitFor(() => expect(gets('/api/gamification/companion')).toBe(2))
    expect(stale('gamification/profile')).toBe(true)
    expect(stale('gamification/coins')).toBe(true)
  })

  it('a failed purchase invalidates nothing', async () => {
    routes = {
      '/api/gamification/items': () => ({ balance: 0, slots: { helmet: [{ ...ITEM, owned: false, equipped: false, affordable: true }] }, loadout: {} }),
    }
    await seed('gamification/profile')
    render(<ShopPage />)
    fireEvent.click(await screen.findByText(/shop\.buy/))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/gamification/shop/buy')).toBe(true))
    await new Promise((r) => setTimeout(r, 10))
    expect(gets('/api/gamification/items')).toBe(1)
    expect(stale('gamification/profile')).toBe(false)
  })
})
