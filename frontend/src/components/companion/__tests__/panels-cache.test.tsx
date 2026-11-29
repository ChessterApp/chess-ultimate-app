/**
 * @vitest-environment jsdom
 *
 * Companion panels grant XP/coins (quest start, Watchtower chapter, due
 * review): a success must invalidate the cached gamification views.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }))
vi.mock('@/lib/analytics/events', () => ({ ANALYTICS_EVENTS: {}, track: vi.fn() }))
vi.mock('@/components/gamification/CelebrationOverlay', () => ({ CelebrationOverlay: () => null }))
vi.mock('../WatchtowerBoard', () => ({
  default: ({ onSubmit }: { onSubmit: (s: unknown) => void }) => <button onClick={() => onSubmit({ squares: [] })}>submit-board</button>,
}))

import QuestStrip from '../QuestStrip'
import WatchtowerPanel from '../WatchtowerPanel'
import DueReviewPanel from '../DueReviewPanel'
import { fetchQuery, fullKey, isFresh, setCacheUser } from '@/lib/cache/queryCache'

const PROMPT = { en: 'Find it', ru: 'Найди', kk: 'Тап' }
let routes: Record<string, () => { status?: number; body: unknown }>
beforeEach(async () => {
  setCacheUser('u1')
  for (const k of ['gamification/profile', 'gamification/companion']) {
    await fetchQuery(fullKey('u1', k), async () => ({}))
  }
  global.fetch = vi.fn(async (url: string) => {
    const r = routes[url]?.() ?? { status: 404, body: {} }
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }) as unknown as typeof fetch
})
afterEach(() => cleanup())

const stale = (k: string) => !isFresh(fullKey('u1', k), 60_000)

describe('companion panels × client data cache', () => {
  it('quest start invalidates gamification keys', async () => {
    const quest = {
      id: 'q1', version: 1, title: PROMPT, description: PROMPT, state: 'available',
      objectives: { done: 0, total: 1, complete: false }, reward_granted: false, xp: 5, coins: 1,
    }
    routes = {
      '/api/gamification/companion/quests': () => ({ body: { quests: [quest] } }),
      '/api/gamification/companion/quests/q1/start': () => ({ body: { ...quest, state: 'active' } }),
    }
    render(<QuestStrip />)
    fireEvent.click(await screen.findByText('quest.start'))
    await waitFor(() => expect(stale('gamification/profile')).toBe(true))
    expect(stale('gamification/companion')).toBe(true)
  })

  it('a correct Watchtower answer invalidates gamification keys; a wrong one does not', async () => {
    let correct = false
    routes = {
      // GET (nodes) and POST (verdict) share the URL; the panel reads what it needs.
      '/api/gamification/companion/watchtower': () => ({
        body: { nodes: [{ node: 'W01', fen: '8/8/8/8/8/8/8/8 w - - 0 1', validator: 'v', prompt: PROMPT, completed: false }], correct },
      }),
    }
    render(<WatchtowerPanel />)
    fireEvent.click(await screen.findByText('watchtower.play'))
    fireEvent.click(screen.getByText('submit-board'))
    await screen.findByText('watchtower.incorrect')
    expect(stale('gamification/profile')).toBe(false)

    correct = true
    fireEvent.click(screen.getByText('submit-board'))
    await waitFor(() => expect(stale('gamification/profile')).toBe(true))
  })

  it('a correct due review invalidates gamification keys', async () => {
    routes = {
      '/api/gamification/companion/reviews/due': () => ({
        body: { due: [{ competency: 'H_ROOK', title_en: 'Rook', title_ru: 'Ладья', title_kk: 'Тура', rung: 0 }] },
      }),
      '/api/gamification/companion/assignments': () => ({
        body: { assignment_id: 'a1', competency: 'H_ROOK', fen: '8/8/8/8/8/8/8/8 w - - 0 1', validator: 'v', prompt: PROMPT },
      }),
      '/api/gamification/companion/reviews': () => ({ body: { correct: true, interval_days: 1 } }),
    }
    render(<DueReviewPanel />)
    fireEvent.click(await screen.findByText('review.start'))
    fireEvent.click(await screen.findByText('submit-board'))
    await waitFor(() => expect(stale('gamification/profile')).toBe(true))
  })
})
