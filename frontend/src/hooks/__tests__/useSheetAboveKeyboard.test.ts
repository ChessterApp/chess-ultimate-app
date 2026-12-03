// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'

let keyboard = { open: false, height: 0, top: 0 }
vi.mock('@/hooks/useOnScreenKeyboard', () => ({ default: () => keyboard }))

import useSheetAboveKeyboard, { sheetOffsets } from '../useSheetAboveKeyboard'

describe('sheetOffsets', () => {
  it('lifts the sheet onto the keyboard and caps it to the visible height', () => {
    expect(sheetOffsets(844, { open: true, top: 0, height: 387 })).toEqual({ open: true, bottom: 457, maxHeight: 379 })
  })

  it('accounts for the visual viewport being scrolled down', () => {
    expect(sheetOffsets(844, { open: true, top: 120, height: 387 }).bottom).toBe(337)
  })

  it('is a no-op while the keyboard is closed', () => {
    expect(sheetOffsets(844, { open: false, top: 0, height: 0 })).toEqual({ open: false, bottom: 0, maxHeight: undefined })
  })

  it('never goes negative', () => {
    expect(sheetOffsets(500, { open: true, top: 300, height: 387 }).bottom).toBe(0)
  })
})

describe('useSheetAboveKeyboard', () => {
  afterEach(() => {
    keyboard = { open: false, height: 0, top: 0 }
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  function focusField(inSheet: boolean) {
    const wrapper = document.createElement('div')
    if (inSheet) wrapper.setAttribute('data-keyboard-sheet', '')
    const input = document.createElement('input')
    wrapper.appendChild(input)
    document.body.appendChild(wrapper)
    input.focus()
    const scroll = vi.fn()
    input.scrollIntoView = scroll
    return scroll
  }

  it('scrolls the focused field inside the sheet into view once the keyboard opens', () => {
    vi.useFakeTimers()
    const scroll = focusField(true)
    const { rerender } = renderHook(() => useSheetAboveKeyboard())
    keyboard = { open: true, height: 387, top: 0 }
    rerender()
    expect(scroll).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('leaves fields outside a keyboard sheet alone', () => {
    vi.useFakeTimers()
    const scroll = focusField(false)
    const { rerender } = renderHook(() => useSheetAboveKeyboard())
    keyboard = { open: true, height: 387, top: 0 }
    rerender()
    vi.advanceTimersByTime(100)
    expect(scroll).not.toHaveBeenCalled()
  })
})
