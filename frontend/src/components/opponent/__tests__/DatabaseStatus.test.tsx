/**
 * @vitest-environment jsdom
 *
 * Nav speed P4 — the "database ready" badge's pulsing dot is decoration, not a
 * loading state (it made /opponent look busy forever to the nav-perf probe);
 * the not-ready state keeps its real spinner.
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '../../../../messages/en.json'
import DatabaseStatus from '../DatabaseStatus'

const mount = (ready: boolean) =>
  render(
    <NextIntlClientProvider locale="en" messages={en as Record<string, unknown>}>
      <DatabaseStatus status={{ indexed: ready, game_count: 10, player_count: 2, indexed_at: null }} />
    </NextIntlClientProvider>,
  )

describe('DatabaseStatus', () => {
  it('ready: the pulsing dot is marked decorative and hidden from assistive tech', () => {
    const { container } = mount(true)
    const dots = container.querySelectorAll('.animate-pulse')
    expect(dots).toHaveLength(1)
    expect(dots[0].hasAttribute('data-decorative')).toBe(true)
    expect(dots[0].getAttribute('aria-hidden')).toBe('true')
  })

  it('indexing: shows the real spinner', () => {
    const { container } = mount(false)
    expect(container.querySelector('.animate-spin')).toBeTruthy()
  })
})
