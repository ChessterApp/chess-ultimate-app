import { describe, it, expect } from 'vitest'
import { Suspense, type ReactElement } from 'react'
import SuspendedGuard from '../SuspendedGuard'

type Gate = ReactElement<{ guard: Promise<unknown>; children: unknown }, (p: unknown) => Promise<ReactElement>>

function gateOf(el: ReactElement) {
  const gate = (el.props as { children: Gate }).children
  return () => gate.type(gate.props)
}

describe('SuspendedGuard', () => {
  it('renders the fallback in its own Suspense boundary', () => {
    const el = SuspendedGuard({ guard: Promise.resolve(), fallback: 'skeleton', children: 'page' })
    expect(el.type).toBe(Suspense)
    expect((el.props as { fallback: unknown }).fallback).toBe('skeleton')
  })

  it('renders children only after the guard resolves', async () => {
    let pass!: () => void
    const guard = new Promise<void>((r) => { pass = r })
    const run = gateOf(SuspendedGuard({ guard, fallback: null, children: 'page' }))
    let rendered: ReactElement | null = null
    const pending = run().then((r) => { rendered = r })
    await Promise.resolve()
    expect(rendered).toBeNull()
    pass()
    await pending
    expect((rendered! as ReactElement<{ children: unknown }>).props.children).toBe('page')
  })

  it('propagates a guard redirect instead of rendering children', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/dashboard;307;' })
    const guard = Promise.reject(redirect)
    const run = gateOf(SuspendedGuard({ guard, fallback: null, children: 'page' }))
    await expect(run()).rejects.toBe(redirect)
  })
})
