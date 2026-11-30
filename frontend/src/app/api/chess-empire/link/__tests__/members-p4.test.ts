/**
 * Nav speed P4 — GET /api/chess-empire/link/members: owned links and family
 * edges load together; names and the branch token in the next round; CE
 * names / branch / tokens come from shared caches (keyed by CE id), so a warm
 * call makes no CE request; a token write drops the token cache.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextCacheStore } from '../../../../../../test/next-cache-model'

vi.mock('next/cache', async () => (await import('../../../../../../test/next-cache-model')).nextCacheModel)

const authState = vi.hoisted(() => ({ userId: 'user_a' as string | null }))
vi.mock('@clerk/nextjs/server', () => ({ auth: async () => ({ userId: authState.userId }) }))

const gate = vi.hoisted(() => ({ release: null as null | (() => void), hold: false }))
const memberRows = vi.hoisted(() => ({
  user_a: [{ state: 'verified', studentId: 's-1', relationship: 'self', source: 'chess_empire' }],
  user_b: [{ state: 'verified', studentId: 's-2', relationship: 'self', source: 'chess_empire' }],
} as Record<string, unknown[]>))
const edgesCalled = vi.fn()
vi.mock('@/lib/chess-empire-member', () => ({
  getVerifiedMembersForUser: (uid: string) =>
    gate.hold
      ? new Promise((r) => (gate.release = () => r(memberRows[uid] ?? [])))
      : Promise.resolve(memberRows[uid] ?? []),
}))
vi.mock('@/lib/family-link-invite', () => ({
  getFamilyLinkedStudentIds: async () => {
    edgesCalled()
    return []
  },
}))
const ce = vi.hoisted(() => ({ names: 0, branches: 0 }))
vi.mock('@/lib/chess-empire-client', () => ({
  fetchStudentDisplayName: async (id: string) => {
    ce.names++
    return id === 's-1' ? 'Aru K' : 'Dana M'
  },
  getStudentBranches: async (ids: string[]) => {
    ce.branches++
    return new Map(ids.map((i) => [i, 'br-1']))
  },
}))
const tokens = vi.hoisted(() => ({ reads: 0, token: 'tok-1' }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const chain: Record<string, unknown> = {}
      chain.select = () => chain
      chain.eq = () => chain
      chain.then = (ok: (v: unknown) => unknown) => {
        tokens.reads++
        return Promise.resolve({
          data: [{ token: tokens.token, kind: 'branch', expires_at: null, revoked_at: null, created_at: '2026-01-01' }],
          error: null,
        }).then(ok)
      }
      return chain
    },
  },
}))

import { GET } from '../members/route'
import { invalidateBranchTokens } from '@/lib/ce-read-cache'

beforeEach(() => {
  nextCacheStore.clear()
  authState.userId = 'user_a'
  gate.hold = false
  ce.names = 0
  ce.branches = 0
  tokens.reads = 0
  tokens.token = 'tok-1'
  edgesCalled.mockClear()
})

describe('link/members (Nav P4)', () => {
  it('starts the family-edge lookup alongside the owned links', async () => {
    gate.hold = true
    const p = GET()
    await new Promise((r) => setTimeout(r, 0))
    expect(edgesCalled).toHaveBeenCalledTimes(1)
    gate.release!()
    expect((await p).status).toBe(200)
  })

  it('a warm call makes no CE or token read; each user only sees their own members', async () => {
    const a1 = await (await GET()).json()
    expect(a1).toEqual({
      members: [{ studentId: 's-1', name: 'Aru K', relationship: 'self', status: 'verified', source: 'chess_empire' }],
      branchToken: 'tok-1',
    })
    const reads = { ...ce, tokens: tokens.reads }
    await GET()
    expect({ ...ce, tokens: tokens.reads }).toEqual(reads)

    authState.userId = 'user_b'
    const b = await (await GET()).json()
    expect(b.members.map((m: { studentId: string; name: string }) => [m.studentId, m.name])).toEqual([['s-2', 'Dana M']])
  })

  it('a token write drops the cached token', async () => {
    await GET()
    tokens.token = 'tok-2'
    expect((await (await GET()).json()).branchToken).toBe('tok-1')
    invalidateBranchTokens()
    expect((await (await GET()).json()).branchToken).toBe('tok-2')
  })
})
