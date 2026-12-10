/** The analysis panel's own border, left + right. */
const PANEL_BORDER_PX = 2;
/** The eval bar beside the board (20px + its border) plus the 8px gap. */
export const ANALYSIS_EVAL_BAR_RESERVE_PX = 30;
/** Never smaller than this, however narrow the panel. */
const MIN_BOARD_PX = 160;

/**
 * The analysis board's size inside its panel. `wanted` is the size the
 * viewport rules (or the user's desktop preference) ask for; `available` is
 * the measured width of the panel's container (null before it is measured).
 * The board is capped so the whole 8×8 fits beside everything else in the
 * row — the viewport width alone over-sizes it next to the app sidebar and
 * the chat list (live audit 10.12: files A/B and H cut off).
 */
export function fitAnalysisBoard(
  wanted: number,
  available: number | null,
  { padding, evalBar, scrollbar = 0 }: { padding: number; evalBar: boolean; scrollbar?: number },
): number {
  const snap = (n: number) => Math.floor(n / 8) * 8;
  if (available === null) return snap(wanted);
  const room = available - PANEL_BORDER_PX - 2 * padding - scrollbar - (evalBar ? ANALYSIS_EVAL_BAR_RESERVE_PX : 0);
  return snap(Math.max(MIN_BOARD_PX, Math.min(wanted, room)));
}
