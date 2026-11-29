/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 't1' }), useRouter: () => ({ push }) }))
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken: async () => 'tok' }) }))
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

import RegisterPage from '../page'
import { fetchQuery, fullKey, isFresh, setCacheUser } from '@/lib/cache/queryCache'

const KEY = fullKey('u1', 'tournaments/calendar/2026/11')
let registerOk = true
beforeEach(async () => {
  setCacheUser('u1')
  await fetchQuery(KEY, async () => [])
  push.mockClear()
  global.fetch = vi.fn(async (url: string) =>
    String(url).endsWith('/register')
      ? new Response(JSON.stringify(registerOk ? {} : { error: 'nope' }), { status: registerOk ? 200 : 400 })
      : new Response('{}', { status: 200 }),
  ) as unknown as typeof fetch
})
afterEach(() => cleanup())

async function submit() {
  render(<RegisterPage />)
  fireEvent.change(screen.getByPlaceholderText('Your full name'), { target: { value: 'Aidos' } })
  fireEvent.submit(screen.getByPlaceholderText('Your full name').closest('form')!)
}

describe('tournament registration × client data cache', () => {
  it('a successful registration invalidates the cached tournament views', async () => {
    registerOk = true
    await submit()
    await waitFor(() => expect(push).toHaveBeenCalledWith('/tournaments/t1'))
    expect(isFresh(KEY, 60_000)).toBe(false)
  })

  it('a rejected registration leaves them alone', async () => {
    registerOk = false
    await submit()
    await screen.findByText('nope')
    expect(isFresh(KEY, 60_000)).toBe(true)
  })
})
