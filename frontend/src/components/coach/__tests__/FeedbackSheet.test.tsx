// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import en from '../../../../messages/en.json'

let keyboard = { open: false, height: 0, top: 0 }
vi.mock('@/hooks/useOnScreenKeyboard', () => ({ default: () => keyboard }))

import FeedbackSheet from '../FeedbackSheet'

function renderSheet() {
  render(
    <NextIntlClientProvider locale="en" messages={en as Record<string, unknown>}>
      <FeedbackSheet onSend={() => {}} onClose={() => {}} />
    </NextIntlClientProvider>,
  )
  return screen.getByRole('dialog')
}

beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
})

afterEach(() => {
  cleanup()
  keyboard = { open: false, height: 0, top: 0 }
})

describe('FeedbackSheet above the on-screen keyboard', () => {
  it('sits on top of the open keyboard and scrolls within the visible height', () => {
    keyboard = { open: true, height: 387, top: 0 }
    const form = renderSheet()
    expect(form.hasAttribute('data-keyboard-managed')).toBe(true)
    expect(form.hasAttribute('data-keyboard-sheet')).toBe(true)
    expect(form.style.marginBottom).toBe('457px')
    expect(form.style.maxHeight).toBe('379px')
    expect(form.className).toContain('overflow-y-auto')
    expect(form.className).not.toContain('safe-area-inset-bottom')
  })

  it('keeps the original styling while the keyboard is closed', () => {
    const form = renderSheet()
    expect(form.style.marginBottom).toBe('')
    expect(form.style.maxHeight).toBe('')
    expect(form.className).toContain('pb-[calc(1rem+env(safe-area-inset-bottom))]')
    expect(form.className).not.toContain('overflow-y-auto')
  })
})
