import { MAX_DEFAULT_BOARD_SIZE } from '@/lib/setting/helper'

/** White frame border around the bot-game board (px), per breakpoint. */
export const BOARD_FRAME_BORDER = { xs: 3, sm: 5 } as const

/**
 * The board size chessground will actually draw for `availablePx` of room.
 * Its renderer floors the board to a multiple of 8 device px, so a wrapper
 * sized to an arbitrary width draws a smaller board and leaves an empty strip
 * on the right and bottom. Sizing the wrapper to this value makes the wrapper
 * and the drawn board identical, for fractional DPRs too.
 */
export function snapBoardPx(availablePx: number, dpr?: number): number {
  if (!(availablePx > 0)) return 0
  const ratio = dpr && dpr > 0 ? dpr : 1
  const px = Math.min(availablePx, MAX_DEFAULT_BOARD_SIZE)
  return (Math.floor((px * ratio + 1e-6) / 8) * 8) / ratio
}

/**
 * The slot the bot-game board lives in. Below md it is a full-width flex item
 * (capped at board max + border, centered) that the page measures to size the
 * board; it never sizes from the board, so it can grow again on resize.
 * Desktop (md+) sits in an `auto` grid column and shrink-wraps the max board.
 */
export const boardSlotSx = {
  boxSizing: 'border-box',
  width: { xs: '100%', md: 'auto' },
  maxWidth: {
    xs: MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.xs,
    sm: MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.sm,
    md: 'none',
  },
  alignSelf: { xs: 'center', md: 'auto' },
} as const

/** The white frame: shrink-wraps the (snapped) board, centered in its slot. */
export const boardFrameSx = {
  boxSizing: 'border-box',
  width: 'fit-content',
  mx: 'auto',
  borderWidth: { xs: `${BOARD_FRAME_BORDER.xs}px`, sm: `${BOARD_FRAME_BORDER.sm}px` },
} as const
