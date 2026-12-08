/**
 * Per-rating engine config for /play Maia bots, keyed by the bot's exact
 * displayed rating. Values are verbatim from the verified low-Elo ladder
 * (chesster-bots phase4/data/ladder.json, commit c765369): Maia is evaluated
 * at `maiaInput` (elo_self = elo_oppo) and the move is picked by the mistake
 * layer with `mistakeParams` (null = plain Maia, no injected mistakes).
 */
import type { MistakeParams } from './mistakeLayer'

export interface LadderEntry {
  maiaInput: number
  mistakeParams: MistakeParams | null
}

export const LADDER: Readonly<Record<number, LadderEntry>> = {
  50: { maiaInput: 300, mistakeParams: { temp_add: 1.0, p_take_free: 0.3, p_hang: 0.07 } },
  100: { maiaInput: 400, mistakeParams: { temp_add: 0.8, p_take_free: 0.35 } },
  200: {
    maiaInput: 600,
    mistakeParams: { temp_add: 0.3, p_take_free: 0.3, p_ignore_threat: 0.7, p_hang: 0.025 },
  },
  300: { maiaInput: 475, mistakeParams: null },
  400: { maiaInput: 530, mistakeParams: null },
  500: { maiaInput: 590, mistakeParams: null },
  600: { maiaInput: 705, mistakeParams: null },
  700: { maiaInput: 845, mistakeParams: null },
  800: { maiaInput: 990, mistakeParams: null },
  900: { maiaInput: 1130, mistakeParams: null },
  1000: { maiaInput: 1320, mistakeParams: null },
}

/** Ladder entry for a displayed rating, or null → legacy behaviour (Maia at rating). */
export function ladderEntry(rating: number): LadderEntry | null {
  return Object.prototype.hasOwnProperty.call(LADDER, rating) ? LADDER[rating] : null
}
