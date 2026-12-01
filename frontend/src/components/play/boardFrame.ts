import { MAX_DEFAULT_BOARD_SIZE } from '@/lib/setting/helper'

/** White frame border around the bot-game board (px), per breakpoint. */
export const BOARD_FRAME_BORDER = { xs: 3, sm: 5 } as const

/**
 * Sizing for the bot-game board frame. Below md the frame is a full-width flex
 * item, but the measured board stops growing at MAX_DEFAULT_BOARD_SIZE — so on
 * tablets / wide phones the frame was wider than the board, leaving an empty
 * strip on the right. Capping the frame at board max + border (and centering
 * it) keeps the board filling the frame edge to edge. Desktop (md+) sits in an
 * `auto` grid column that already shrink-wraps the board.
 */
export const boardFrameSizeSx = {
  boxSizing: 'border-box',
  width: { xs: '100%', md: 'auto' },
  maxWidth: {
    xs: MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.xs,
    sm: MAX_DEFAULT_BOARD_SIZE + 2 * BOARD_FRAME_BORDER.sm,
    md: 'none',
  },
  alignSelf: { xs: 'center', md: 'auto' },
  borderWidth: { xs: `${BOARD_FRAME_BORDER.xs}px`, sm: `${BOARD_FRAME_BORDER.sm}px` },
} as const
