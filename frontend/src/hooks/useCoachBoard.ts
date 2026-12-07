import { useState, useCallback, useRef, useEffect } from 'react';
import { Key } from 'chessground/types';
import { Chess } from 'chess.js';
import type {
  BoardAction,
  CoachBoardState,
  PuzzleState,
} from '@/types/coach';

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Resolve one puzzle-solution move against a position. Hermes writes
 * solutions in SAN (board_control.py: "Solution moves in SAN"); the board
 * reports the played move as squares. Resolving both through chess.js lets
 * `Qxh7+`, `Qh7` and `d1h7` all match the same move.
 */
export function resolveSolutionMove(
  fen: string,
  notation: string,
): { from: string; to: string; san: string } | null {
  const text = (notation ?? '').trim();
  if (!text) return null;

  try {
    const move = new Chess(fen).move(text);
    return { from: move.from, to: move.to, san: move.san };
  } catch {
    // Not SAN for this position — try UCI.
  }

  const uci = text.toLowerCase();
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
    try {
      const move = new Chess(fen).move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci[4] ? { promotion: uci[4] } : {}),
      });
      return { from: move.from, to: move.to, san: move.san };
    } catch {
      // Illegal in this position.
    }
  }

  return null;
}

/**
 * A coach puzzle's solution alternates the student's moves and the opponent's
 * replies — student, reply, student, … (Hermes takes Lichess puzzles, which
 * end on the student's move: src/tools/puzzles.py counts the solver's moves as
 * every other one from the first). The board plays the replies itself, after
 * this pause so the student sees their own move land first; the student is
 * never asked to make the opponent's move (tester, 18.11: in a three-move
 * warm-up puzzle «Дальше» left Black to move and only Black's pieces moved).
 */
export const PUZZLE_REPLY_DELAY_MS = 500;

function sideToMove(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** The side the student plays in a puzzle: the side to move in its starting position. */
export function puzzleStudentColor(puzzleFen: string): 'white' | 'black' {
  return sideToMove(puzzleFen);
}

/** The student's own moves in a solution — what «Шаг N из M» counts (tester, 18.11). */
export function puzzleStudentMoves(solution: string[]): number {
  return Math.ceil(solution.length / 2);
}

/** The solution's next move is the opponent's reply: the board plays it, the student waits. */
/** Placement, side to move and castling — what two FENs of one position share. */
function samePosition(a: string, b: string): boolean {
  return a.split(' ').slice(0, 3).join(' ') === b.split(' ').slice(0, 3).join(' ');
}

/** The positions from *puzzle*'s start to *target* along its solution and the puzzle's progress there, or null when
 *  *target* is the start or off the line (useCoachBoard.restorePuzzleTo; the app's coach-board `replayPuzzleTo`). */
export function replayPuzzle(puzzle: PuzzleState | null, target: string | null | undefined):
  { fens: string[]; puzzle: PuzzleState } | null {
  if (!puzzle || !target || samePosition(target, puzzle.fen)) return null;
  try {
    const chess = new Chess(puzzle.fen);
    const fens = [chess.fen()];
    for (let i = 0; i < puzzle.solution.length; i++) {
      const move = resolveSolutionMove(chess.fen(), puzzle.solution[i]);
      if (!move) return null;
      chess.move(move.san);
      fens.push(chess.fen());
      if (samePosition(chess.fen(), target)) {
        const played = i + 1;
        // Solved once no move of the student's is left (theirs are the even ones).
        const lastStudent = puzzle.solution.length - 1 - ((puzzle.solution.length - 1) % 2);
        return { fens, puzzle: { ...puzzle, currentMoveIndex: played, solved: played > lastStudent } };
      }
    }
  } catch {
    /* an unreadable solution: the puzzle as it was set */
  }
  return null;
}

/** The student's moves already played in *puzzle* — where its «Шаг N из M» starts. */
export function puzzleStudentMovesDone(puzzle: PuzzleState | null): number {
  return puzzle ? Math.ceil(puzzle.currentMoveIndex / 2) : 0;
}

export function puzzleReplyDue(puzzle: PuzzleState | null): boolean {
  return !!puzzle && puzzle.currentMoveIndex % 2 === 1 && puzzle.currentMoveIndex < puzzle.solution.length;
}

interface UseCoachBoardReturn extends CoachBoardState {
  /** The positions of the loaded history; `moveIndex` points into it. */
  fens: string[];
  applyBoardAction: (action: BoardAction) => void;
  applyBoardActions: (actions: BoardAction[]) => void;
  nextMove: () => void;
  prevMove: () => void;
  firstMove: () => void;
  lastMove: () => void;
  validatePuzzleMove: (from: string, to: string) => 'correct' | 'wrong' | 'solved';
  /** Play the opponent's reply now if one is due (it is also played on its own after PUZZLE_REPLY_DELAY_MS). */
  playPuzzleReply: () => void;
  /** A puzzle restored with its session goes on from the position the session kept. */
  restorePuzzleTo: (target: string | null | undefined) => void;
  resetBoard: () => void;
  setFenFromMove: (from: Key, to: Key, promotion?: 'q' | 'r' | 'b' | 'n') => void;
  /** Jump to a ply of the loaded history (0 = start position). */
  goToMove: (index: number) => void;
  setOrientation: (orientation: 'white' | 'black') => void;
}

/**
 * Hook to manage the coach board state.
 * Handles board actions from the AI, move navigation, and puzzle validation.
 */
/** The place the server gave a warm-up puzzle, when it is a sane one; else none. */
export function puzzlePlace(place: unknown): { n: number; of: number } | undefined {
  const p = place as { n?: unknown; of?: unknown } | null | undefined;
  const n = Number(p?.n);
  const of = Number(p?.of);
  return Number.isInteger(n) && Number.isInteger(of) && n >= 1 && of >= 2 && n <= of ? { n, of } : undefined;
}

export function useCoachBoard(): UseCoachBoardReturn {
  const [fen, setFen] = useState(DEFAULT_FEN);
  const [pgn, setPgn] = useState('');
  const [moveIndex, setMoveIndex] = useState(-1);
  const [arrows, setArrows] = useState<Array<{ from: Key; to: Key; brush: string }>>([]);
  const [highlights, setHighlights] = useState<Key[]>([]);
  const [orientation, setOrientationState] = useState<'white' | 'black'>('white');
  // The board's side before a puzzle turned it to the puzzle's: given back when the puzzle leaves the board (tester
  // 20.11: after a puzzle for Black every following position stayed upside down).
  const orientationRef = useRef<'white' | 'black'>('white');
  const outsidePuzzleRef = useRef<'white' | 'black' | null>(null);
  // Every `set_puzzle` applied is a puzzle put up — the same one sent again too (PuzzleState.epoch).
  const puzzleEpochRef = useRef(0);
  const setOrientation = useCallback((next: 'white' | 'black') => {
    orientationRef.current = next;
    setOrientationState(next);
  }, []);
  /** A puzzle leaves the board: its turn of the board goes with it. */
  const leavePuzzleOrientation = useCallback(() => {
    if (outsidePuzzleRef.current === null) return;
    setOrientation(outsidePuzzleRef.current);
    outsidePuzzleRef.current = null;
  }, [setOrientation]);
  const [puzzleMode, setPuzzleMode] = useState(false);
  const [puzzleState, setPuzzleState] = useState<PuzzleState | null>(null);

  // Internal: list of FENs for navigation (PGN-loaded games AND manual play)
  const [pgnFens, setPgnFens] = useState<string[]>([]);

  // Refs mirror the latest state so setFenFromMove can build history atomically
  // (no stale closures) even across rapid manual moves within a single tick.
  const fenRef = useRef(fen);
  const pgnFensRef = useRef(pgnFens);
  const moveIndexRef = useRef(moveIndex);
  const puzzleStateRef = useRef(puzzleState);
  useEffect(() => {
    fenRef.current = fen;
    pgnFensRef.current = pgnFens;
    moveIndexRef.current = moveIndex;
    puzzleStateRef.current = puzzleState;
  }, [fen, pgnFens, moveIndex, puzzleState]);

  // The puzzle's state through the ref first, as commitHistory does for the position: the reply's timer and an
  // early «Дальше» may both reach playPuzzleReply, and the second must see the reply already played.
  const commitPuzzle = useCallback((next: PuzzleState) => {
    puzzleStateRef.current = next;
    setPuzzleState(next);
  }, []);

  // Set position + history through the refs first: the coach's actions arrive
  // as one batch per turn (e.g. load_pgn followed by navigate), and the later
  // actions must see the history the earlier ones just built, not the closure.
  const commitHistory = useCallback((fens: string[], index: number) => {
    const safeIndex = Math.max(0, Math.min(index, fens.length - 1));
    fenRef.current = fens[safeIndex];
    pgnFensRef.current = fens;
    moveIndexRef.current = safeIndex;
    setPgnFens(fens);
    setMoveIndex(safeIndex);
    setFen(fens[safeIndex]);
  }, []);

  const applyBoardAction = useCallback((action: BoardAction) => {
    switch (action.type) {
      case 'set_fen': {
        commitHistory([action.fen], 0);
        setArrows([]);
        setHighlights([]);
        setPuzzleMode(false);
        setPuzzleState(null);
        leavePuzzleOrientation();
        break;
      }

      case 'load_pgn': {
        try {
          const chess = new Chess();
          chess.loadPgn(action.pgn);
          const history = chess.history({ verbose: true });

          // Build FEN list from PGN — from its FEN header when it has one: a game against the coach started from a
          // position (04.12) failed on its first move replayed from the initial position, and the load was dropped.
          const fenList: string[] = history.length
            ? [history[0].before, ...history.map((move) => move.after)]
            : [chess.fen()];

          setPgn(action.pgn);
          commitHistory(fenList, fenList.length - 1);
          leavePuzzleOrientation();
          setArrows([]);
          setHighlights([]);
          setPuzzleMode(false);
          setPuzzleState(null);
        } catch {
          // Invalid PGN, ignore
        }
        break;
      }

      case 'set_puzzle': {
        commitHistory([action.fen], 0);
        setPuzzleMode(true);
        const place = puzzlePlace(action.place);
        puzzleEpochRef.current += 1;
        commitPuzzle({
          fen: action.fen,
          solution: action.solution,
          currentMoveIndex: 0,
          solved: false,
          ...(place ? { place } : {}),
          epoch: puzzleEpochRef.current,
        });
        setArrows([]);
        setHighlights([]);
        // The board faces the side the student plays (tester, 18.11: Black's puzzles were shown from White's side);
        // the side it had before the first puzzle comes back when the puzzles end.
        if (outsidePuzzleRef.current === null) outsidePuzzleRef.current = orientationRef.current;
        setOrientation(puzzleStudentColor(action.fen));
        break;
      }

      case 'draw_arrows': {
        setArrows(
          action.arrows.map((a) => ({
            from: a.from as Key,
            to: a.to as Key,
            brush: a.brush,
          }))
        );
        break;
      }

      case 'highlight_squares': {
        setHighlights(action.squares as Key[]);
        break;
      }

      case 'navigate': {
        const fens = pgnFensRef.current;
        const index = moveIndexRef.current;
        if (fens.length === 0) break;
        let newIndex = index;
        switch (action.direction) {
          case 'first':
            newIndex = 0;
            break;
          case 'prev':
            newIndex = Math.max(0, index - 1);
            break;
          case 'next':
            newIndex = Math.min(fens.length - 1, index + 1);
            break;
          case 'last':
            newIndex = fens.length - 1;
            break;
        }
        commitHistory(fens, newIndex);
        break;
      }

      case 'flip_board': {
        setOrientation(orientationRef.current === 'white' ? 'black' : 'white');
        break;
      }

      case 'clear_board': {
        commitHistory([DEFAULT_FEN], 0);
        setPgn('');
        setArrows([]);
        setHighlights([]);
        setPuzzleMode(false);
        setPuzzleState(null);
        break;
      }
    }
  }, [commitHistory, commitPuzzle, leavePuzzleOrientation, setOrientation]);

  const applyBoardActions = useCallback(
    (actions: BoardAction[]) => {
      for (const action of actions) {
        applyBoardAction(action);
      }
    },
    [applyBoardAction]
  );

  const goToMove = useCallback((index: number) => {
    const fens = pgnFensRef.current;
    if (fens.length === 0) return;
    commitHistory(fens, index);
  }, [commitHistory]);

  const nextMove = useCallback(() => {
    if (pgnFens.length > 0 && moveIndex < pgnFens.length - 1) {
      const newIndex = moveIndex + 1;
      setMoveIndex(newIndex);
      setFen(pgnFens[newIndex]);
    }
  }, [pgnFens, moveIndex]);

  const prevMove = useCallback(() => {
    if (pgnFens.length > 0 && moveIndex > 0) {
      const newIndex = moveIndex - 1;
      setMoveIndex(newIndex);
      setFen(pgnFens[newIndex]);
    }
  }, [pgnFens, moveIndex]);

  const firstMove = useCallback(() => {
    if (pgnFens.length > 0) {
      setMoveIndex(0);
      setFen(pgnFens[0]);
    }
  }, [pgnFens]);

  const lastMove = useCallback(() => {
    if (pgnFens.length > 0) {
      const lastIndex = pgnFens.length - 1;
      setMoveIndex(lastIndex);
      setFen(pgnFens[lastIndex]);
    }
  }, [pgnFens]);

  const validatePuzzleMove = useCallback(
    (from: string, to: string): 'correct' | 'wrong' | 'solved' => {
      if (!puzzleState || puzzleState.solved) return 'wrong';
      // Only the student's own moves are checked: never while the opponent's reply is due, never a move of the
      // opponent's side (tester, 18.11: «Кe7» for Black was taken as the student's second move).
      if (puzzleReplyDue(puzzleState)) return 'wrong';
      if (sideToMove(fen) !== puzzleStudentColor(puzzleState.fen)) return 'wrong';

      const expected = resolveSolutionMove(
        fen,
        puzzleState.solution[puzzleState.currentMoveIndex],
      );
      if (!expected || expected.from !== from || expected.to !== to) return 'wrong';

      // Solved once no move of the student's is left: a reply that ends the line is still played by the board.
      const nextIndex = puzzleState.currentMoveIndex + 1;
      const isSolved = nextIndex >= puzzleState.solution.length - 1;

      // Apply the resolved move (SAN carries the promotion piece, if any).
      try {
        const chess = new Chess(fen);
        chess.move(expected.san);
        commitHistory([...pgnFensRef.current.slice(0, moveIndexRef.current + 1), chess.fen()],
          moveIndexRef.current + 1);
      } catch {
        // Unreachable: the move was just resolved against this position.
      }

      commitPuzzle({
        ...puzzleState,
        currentMoveIndex: nextIndex,
        solved: isSolved,
      });

      return isSolved ? 'solved' : 'correct';
    },
    [puzzleState, fen, commitHistory, commitPuzzle]
  );

  /**
   * The opponent's reply (tester, 18.11): the solution's next move, played on the position the student's move
   * produced — the tip of the history, whatever ‹ › show meanwhile — and appended to the history, so the move strip
   * lists it and the page saves the position it leads to (the study board's debounced PATCH) as it does a move of
   * the student's. A reply that does not resolve is passed over rather than left for the student to play.
   */
  const playPuzzleReply = useCallback(() => {
    const puzzle = puzzleStateRef.current;
    if (!puzzle || !puzzleReplyDue(puzzle)) return;
    const fens = pgnFensRef.current;
    const tip = fens.length ? fens[fens.length - 1] : fenRef.current;
    const reply =
      sideToMove(tip) !== puzzleStudentColor(puzzle.fen)
        ? resolveSolutionMove(tip, puzzle.solution[puzzle.currentMoveIndex])
        : null;
    if (reply) {
      try {
        const chess = new Chess(tip);
        chess.move(reply.san);
        const next = [...(fens.length ? fens : [tip]), chess.fen()];
        commitHistory(next, next.length - 1);
      } catch {
        // Unreachable: the move was just resolved against this position.
      }
    }
    commitPuzzle({ ...puzzle, currentMoveIndex: puzzle.currentMoveIndex + 1 });
  }, [commitHistory, commitPuzzle]);

  /**
   * A puzzle restored with its session goes on where it was (tester, 19.11: a course puzzle solved, the page opened
   * again — the board back at the start and «Ходов пока нет»): the solution is played from the puzzle's position up
   * to *target*, the position the session kept, so the moves are in the strip and the steps go on from there. A
   * position off the line, or the start: the puzzle as it was set. Call it right after the puzzle's set_puzzle.
   */
  const restorePuzzleTo = useCallback((target: string | null | undefined) => {
    const next = replayPuzzle(puzzleStateRef.current, target);
    if (!next) return;
    commitHistory(next.fens, next.fens.length - 1);
    commitPuzzle(next.puzzle);
  }, [commitHistory, commitPuzzle]);

  // The reply is played on its own after a short pause; a new puzzle, a reset or an early play cancels the timer.
  const replyDue = puzzleReplyDue(puzzleState);
  useEffect(() => {
    if (!replyDue) return;
    const timer = setTimeout(playPuzzleReply, PUZZLE_REPLY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [replyDue, puzzleState, playPuzzleReply]);

  const resetBoard = useCallback(() => {
    commitHistory([DEFAULT_FEN], 0);
    setPgn('');
    setArrows([]);
    setHighlights([]);
    setPuzzleMode(false);
    setPuzzleState(null);
    outsidePuzzleRef.current = null;
    setOrientation('white');
  }, [commitHistory, setOrientation]);

  const setFenFromMove = useCallback((from: Key, to: Key, promotion?: 'q' | 'r' | 'b' | 'n') => {
    const baseFen = fenRef.current;
    let newFen: string;
    try {
      const chess = new Chess(baseFen);
      chess.move({ from: from as string, to: to as string, promotion: promotion ?? 'q' });
      newFen = chess.fen();
    } catch {
      // Illegal move, ignore
      return;
    }

    const prevFens = pgnFensRef.current;
    const prevIndex = moveIndexRef.current;

    let newFens: string[];
    if (prevFens.length === 0) {
      // No history yet: seed the pre-move position as the navigable base,
      // then append the new position.
      newFens = [baseFen, newFen];
    } else {
      // Truncate any forward history, then append the new position.
      newFens = [...prevFens.slice(0, prevIndex + 1), newFen];
    }
    const newIndex = newFens.length - 1;

    // Keep refs in sync synchronously so rapid successive moves see fresh values.
    fenRef.current = newFen;
    pgnFensRef.current = newFens;
    moveIndexRef.current = newIndex;

    setFen(newFen);
    setPgnFens(newFens);
    setMoveIndex(newIndex);
  }, []);

  return {
    fen,
    pgn,
    moveIndex,
    fens: pgnFens,
    arrows,
    highlights,
    orientation,
    puzzleMode,
    puzzleState,
    restorePuzzleTo,
    applyBoardAction,
    applyBoardActions,
    nextMove,
    prevMove,
    firstMove,
    lastMove,
    validatePuzzleMove,
    playPuzzleReply,
    resetBoard,
    setFenFromMove,
    goToMove,
    setOrientation,
  };
}
