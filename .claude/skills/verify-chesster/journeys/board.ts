import { Chess } from 'chess.js';
import { expect, type Locator, type Page } from '@playwright/test';

// Chessground boards (Puzzle Rush, Tug of War, /play) put no FEN or square attributes in the
// DOM, but every rendered piece carries its square as the JS property `cgKey`. These helpers
// read the position from that and click squares by geometry.

/** Square → piece ("e4" → "wP") as currently rendered on `board` (a `cg-board` locator). */
export async function readBoard(board: Locator): Promise<Record<string, string>> {
  return board.evaluate((el) => {
    const roles: Record<string, string> = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' };
    const out: Record<string, string> = {};
    el.querySelectorAll('piece').forEach((node) => {
      const p = node as HTMLElement & { cgKey?: string };
      if (!p.cgKey || p.classList.contains('ghost') || p.classList.contains('fading')) return;
      const role = Object.keys(roles).find((r) => p.classList.contains(r));
      if (role) out[p.cgKey] = (p.classList.contains('white') ? 'w' : 'b') + roles[role];
    });
    return out;
  });
}

/** Square → piece for a FEN, in the same shape as readBoard. */
export function placement(fen: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of new Chess(fen).board())
    for (const sq of row) if (sq) out[sq.square] = sq.color + sq.type.toUpperCase();
  return out;
}

export const samePlacement = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/** FEN after playing UCI `moves` from `fen`. */
export function applyUci(fen: string, moves: string[]): string {
  const chess = new Chess(fen);
  for (const m of moves) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  return chess.fen();
}

async function orientation(board: Locator): Promise<'white' | 'black'> {
  return board.evaluate((el) => (el.closest('.orientation-black') ? 'black' : 'white'));
}

async function squareCenter(board: Locator, key: string) {
  const box = (await board.boundingBox())!;
  const sq = box.width / 8;
  const file = key.charCodeAt(0) - 97;
  const rank = Number(key[1]) - 1;
  const [col, row] = (await orientation(board)) === 'white' ? [file, 7 - rank] : [7 - file, rank];
  return { x: box.x + (col + 0.5) * sq, y: box.y + (row + 0.5) * sq };
}

/** Plays a UCI move by clicking the origin then the destination square. */
export async function clickMove(page: Page, board: Locator, uci: string) {
  if (uci.length > 4) throw new Error(`promotion ${uci} is not supported by clickMove`);
  const from = await squareCenter(board, uci.slice(0, 2));
  const to = await squareCenter(board, uci.slice(2, 4));
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(to.x, to.y);
}

/** Waits until `board` renders exactly the position of `fen`. */
export async function expectPosition(board: Locator, fen: string, timeout = 15_000) {
  const want = placement(fen);
  await expect.poll(async () => samePlacement(await readBoard(board), want), { timeout }).toBe(true);
}

/** A puzzle as both games' packs serve it: `moves` is a UCI line from `fen`. */
export type LinePuzzle = { id: string; fen: string; moves: string[] };

/**
 * The puzzle of `pool` whose position (after the first `skip` moves of its line) is the one
 * on `board` — how a journey learns the solution without mocking the pack.
 */
export async function findOnBoard(board: Locator, pool: LinePuzzle[], skip: number) {
  const onBoard = await readBoard(board);
  const hit = pool.find((p) => samePlacement(placement(applyUci(p.fen, p.moves.slice(0, skip))), onBoard));
  if (!hit) throw new Error(`board position matches none of the ${pool.length} pack puzzles seen`);
  return { puzzle: hit, fen: applyUci(hit.fen, hit.moves.slice(0, skip)), line: hit.moves.slice(skip) };
}

/** Plays a solver line (solver moves at even indices), waiting for each auto-played reply. */
export async function solveLine(page: Page, board: Locator, fen: string, line: string[]) {
  for (let i = 0; i < line.length; i += 2) {
    await clickMove(page, board, line[i]);
    fen = applyUci(fen, [line[i]]);
    if (i + 1 < line.length) {
      fen = applyUci(fen, [line[i + 1]]);
      await expectPosition(board, fen);
    }
  }
}
