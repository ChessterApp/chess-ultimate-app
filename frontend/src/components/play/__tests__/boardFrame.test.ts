import { describe, it, expect } from 'vitest'
import { boardSlotSx, boardFrameSx, BOARD_FRAME_BORDER, snapBoardPx } from '../boardFrame'
import { MAX_DEFAULT_BOARD_SIZE } from '@/lib/setting/helper'

/** What chessground's renderer draws for a wrapper of `px` (render.js). */
const drawn = (px: number, dpr: number) => (Math.floor((px * dpr) / 8) * 8) / dpr

describe('boardSlotSx', () => {
  it('caps the mobile/tablet slot at the max board size plus its border', () => {
    expect(boardSlotSx.maxWidth.xs).toBe(MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.xs)
    expect(boardSlotSx.maxWidth.sm).toBe(MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.sm)
    expect(boardSlotSx.boxSizing).toBe('border-box')
  })

  it('fills the available width below md and centers the slot', () => {
    expect(boardSlotSx.width.xs).toBe('100%')
    expect(boardSlotSx.alignSelf.xs).toBe('center')
  })

  it('leaves the desktop grid column to shrink-wrap the board', () => {
    expect(boardSlotSx.maxWidth.md).toBe('none')
    expect(boardSlotSx.width.md).toBe('auto')
  })
})

describe('boardFrameSx', () => {
  it('shrink-wraps the board and centers it in the slot', () => {
    expect(boardFrameSx.width).toBe('fit-content')
    expect(boardFrameSx.mx).toBe('auto')
  })

  it('keeps the border widths in sync with BOARD_FRAME_BORDER', () => {
    expect(boardFrameSx.borderWidth).toEqual({
      xs: `${BOARD_FRAME_BORDER.xs}px`,
      sm: `${BOARD_FRAME_BORDER.sm}px`,
    })
  })
})

describe('snapBoardPx', () => {
  it('floors to a multiple of 8 px at dpr 1', () => {
    expect(snapBoardPx(494, 1)).toBe(488)
    expect(snapBoardPx(520, 1)).toBe(520)
  })

  it('caps at the max board size', () => {
    expect(snapBoardPx(600, 1)).toBe(MAX_DEFAULT_BOARD_SIZE)
  })

  it('snaps in device px at dpr 2', () => {
    expect(snapBoardPx(494, 2)).toBe(492)
  })

  it.each([1, 1.5, 2, 2.625, 3])('matches what chessground draws at dpr %s', (dpr) => {
    for (const avail of [300, 383, 494, 517, 520]) {
      const r = snapBoardPx(avail, dpr)
      expect(r).toBeLessThanOrEqual(avail)
      expect(drawn(r, dpr)).toBeCloseTo(r, 6)
      // No bigger board fits: the next device-px step would exceed the room.
      expect(r + 8 / dpr).toBeGreaterThan(Math.min(avail, MAX_DEFAULT_BOARD_SIZE))
    }
  })

  it('returns 0 for no room', () => {
    expect(snapBoardPx(0, 1)).toBe(0)
    expect(snapBoardPx(-10, 2)).toBe(0)
  })

  it('treats a missing or invalid dpr as 1', () => {
    expect(snapBoardPx(494, 0)).toBe(488)
    expect(snapBoardPx(494, -1)).toBe(488)
    expect(snapBoardPx(494)).toBe(488)
  })
})
