// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render } from '@testing-library/react'

let keyboard = { open: false, height: 0, top: 0 }
vi.mock('@/hooks/useOnScreenKeyboard', () => ({ default: () => keyboard }))

import MoveActionSheet from '../MoveActionSheet'

function renderSheet() {
  render(
    <MoveActionSheet
      open
      view="comment"
      title="12. Nf3"
      actions={[]}
      onAction={() => {}}
      onClose={() => {}}
      comment=""
      onCommentSave={() => {}}
      labels={{ save: 'Save', cancel: 'Cancel', deleteComment: 'Delete' }}
    />,
  )
  // MUI Drawer renders in a portal.
  return document.querySelector<HTMLElement>('[data-keyboard-sheet]')!
}

beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
})

afterEach(() => {
  cleanup()
  keyboard = { open: false, height: 0, top: 0 }
})

describe('MoveActionSheet above the on-screen keyboard', () => {
  it('sits on top of the open keyboard and fits above it', () => {
    keyboard = { open: true, height: 387, top: 0 }
    const paper = renderSheet()
    expect(paper.hasAttribute('data-keyboard-managed')).toBe(true)
    const style = getComputedStyle(paper)
    expect(style.bottom).toBe('457px')
    expect(style.maxHeight).toBe('min(80vh, 379px)')
    expect(style.paddingBottom).toBe('12px')
  })

  it('keeps the original styling while the keyboard is closed', () => {
    const paper = renderSheet()
    const style = getComputedStyle(paper)
    expect(style.bottom).toBe('0px')
    expect(style.maxHeight).toBe('80vh')
  })
})
