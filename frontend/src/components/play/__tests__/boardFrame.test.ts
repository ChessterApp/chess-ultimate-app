import { describe, it, expect } from 'vitest'
import { boardFrameSizeSx, BOARD_FRAME_BORDER } from '../boardFrame'
import { MAX_DEFAULT_BOARD_SIZE } from '@/lib/setting/helper'

describe('boardFrameSizeSx', () => {
  it('caps the mobile/tablet frame at the max board size plus its border', () => {
    expect(boardFrameSizeSx.maxWidth.xs).toBe(MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.xs)
    expect(boardFrameSizeSx.maxWidth.sm).toBe(MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.sm)
    expect(boardFrameSizeSx.boxSizing).toBe('border-box')
  })

  it('fills the available width below md and centers the frame', () => {
    expect(boardFrameSizeSx.width.xs).toBe('100%')
    expect(boardFrameSizeSx.alignSelf.xs).toBe('center')
  })

  it('leaves the desktop grid column to shrink-wrap the board', () => {
    expect(boardFrameSizeSx.maxWidth.md).toBe('none')
    expect(boardFrameSizeSx.width.md).toBe('auto')
  })

  it('keeps the border widths in sync with the frame cap', () => {
    expect(boardFrameSizeSx.borderWidth).toEqual({
      xs: `${BOARD_FRAME_BORDER.xs}px`,
      sm: `${BOARD_FRAME_BORDER.sm}px`,
    })
  })
})
