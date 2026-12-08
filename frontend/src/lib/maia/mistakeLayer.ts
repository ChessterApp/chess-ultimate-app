/**
 * Maia + probabilistic beginner errors, for bots weaker than plain Maia plays.
 * TypeScript port of `choose()` in chesster-bots phase3/mistake_layer.py (and
 * the phase1 helpers en_prise / free_captures / mates_in_one / VAL). Same order
 * of checks, same probabilities; with all params 0 no extra rng draws are made,
 * so the move is exactly selectMove(policy, 1.0) over the legal policy.
 */
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'

export type Rng = () => number

export interface MistakeParams {
  temp_add?: number
  p_miss_m1?: number
  p_take_free?: number
  p_ignore_threat?: number
  p_hang?: number
  p_random?: number
}

export const VAL: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
const uci = (m: Move): string => m.from + m.to + (m.promotion ?? '')

/** Temperature-weighted sampling over a {uci: prob} policy. */
export function selectMove(
  moveProbs: Record<string, number>,
  temperature: number = 1.0,
  rng: Rng = Math.random,
): string {
  const moves = Object.keys(moveProbs)
  const scaled = moves.map((m) => Math.pow(moveProbs[m], 1 / temperature))
  const sum = scaled.reduce((a, b) => a + b, 0)
  let r = rng()
  for (let i = 0; i < moves.length; i++) {
    r -= scaled[i] / sum
    if (r <= 0) return moves[i]
  }
  return moves[moves.length - 1]
}

/** Squares of `color` pieces (non-king) attacked and undefended, or attacked by a cheaper piece. */
export function enPrise(board: Chess, color: Color): Set<Square> {
  const out = new Set<Square>()
  for (const row of board.board()) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k') continue
      const atk = board.attackers(p.square, other(color))
      if (!atk.length) continue
      if (!board.attackers(p.square, color).length) {
        out.add(p.square)
        continue
      }
      if (Math.min(...atk.map((a) => VAL[board.get(a)!.type])) < VAL[p.type]) out.add(p.square)
    }
  }
  return out
}

/** UCI captures that win material outright (undefended target, or target worth more than capturer). */
export function freeCaptures(board: Chess): Set<string> {
  const mover = board.turn()
  const res = new Set<string>()
  for (const mv of board.moves({ verbose: true })) {
    if (!mv.captured || mv.isEnPassant()) continue
    if (!board.attackers(mv.to, other(mover)).length || VAL[mv.captured] > VAL[mv.piece]) res.add(uci(mv))
  }
  return res
}

export function matesInOne(board: Chess): Set<string> {
  const r = new Set<string>()
  for (const mv of board.moves({ verbose: true })) {
    board.move(mv)
    if (board.isCheckmate()) r.add(uci(mv))
    board.undo()
  }
  return r
}

function legalMoves(board: Chess): Map<string, Move> {
  return new Map(board.moves({ verbose: true }).map((m) => [uci(m), m]))
}

/** Moves after which a minor/major piece of the mover is newly en prise. */
export function hangingMoves(board: Chess, moves: string[]): string[] {
  const me = board.turn()
  const pre = enPrise(board, me)
  const legal = legalMoves(board)
  const out: string[] = []
  for (const m of moves) {
    board.move(legal.get(m)!)
    const hangs = [...enPrise(board, me)].some((sq) => !pre.has(sq) && VAL[board.get(sq)!.type] >= 3)
    if (hangs && !board.isCheckmate()) out.push(m)
    board.undo()
  }
  return out
}

/** Moves after which a minor/major piece of the mover that was en prise still is. */
export function ignoringMoves(board: Chess, moves: string[]): string[] {
  const me = board.turn()
  const pre = [...enPrise(board, me)].filter((sq) => VAL[board.get(sq)!.type] >= 3)
  if (!pre.length) return []
  const legal = legalMoves(board)
  const out: string[] = []
  for (const m of moves) {
    const mv = legal.get(m)!
    if (pre.includes(mv.from)) continue
    board.move(mv)
    const post = enPrise(board, me)
    if (pre.some((sq) => post.has(sq)) && !board.isCheckmate()) out.push(m)
    board.undo()
  }
  return out
}

/** Maia policy restricted to legal moves (uniform fallback if Maia gives none). */
function legalPolicy(board: Chess, policy: Record<string, number>): Record<string, number> {
  const legal = legalMoves(board)
  const pol: Record<string, number> = {}
  for (const [m, p] of Object.entries(policy)) if (legal.has(m)) pol[m] = p
  if (Object.keys(pol).length) return pol
  for (const m of legal.keys()) pol[m] = 1.0
  return pol
}

/** Pick a UCI move for `fen` from the Maia policy, injecting beginner errors per `params`. */
export function choose(
  fen: string,
  policy: Record<string, number>,
  params: MistakeParams,
  rng: Rng = Math.random,
): string {
  const board = new Chess(fen)
  const pol = legalPolicy(board, policy)
  const sample = (moves: string[]) =>
    selectMove(Object.fromEntries(moves.map((m) => [m, pol[m]])), 1.0 + (params.temp_add ?? 0), rng)
  const fire = (p: number) => p > 0 && rng() < p

  let cands = Object.keys(pol)
  if ((params.p_miss_m1 ?? 0) > 0) {
    const m1 = matesInOne(board)
    if (m1.size && m1.size < cands.length && fire(params.p_miss_m1!)) cands = cands.filter((m) => !m1.has(m))
  }
  if ((params.p_take_free ?? 0) > 0) {
    const free = freeCaptures(board)
    const fc = cands.filter((m) => free.has(m))
    if (fc.length && fire(params.p_take_free!)) return sample(fc)
  }
  if ((params.p_ignore_threat ?? 0) > 0) {
    const im = ignoringMoves(board, cands)
    if (im.length && fire(params.p_ignore_threat!)) return sample(im)
  }
  if (fire(params.p_hang ?? 0)) {
    const hm = hangingMoves(board, cands)
    if (hm.length) return sample(hm)
  }
  if (fire(params.p_random ?? 0)) return cands[Math.floor(rng() * cands.length)]
  return sample(cands)
}
