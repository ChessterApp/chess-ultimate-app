/**
 * TugBoard — a thin, self-contained chess board for Tug of War.
 *
 * Built on chessground (already a dependency) + chess.js. It shows one puzzle,
 * lets the solving team play the solution line (tap-piece → tap-square, drag
 * optional), auto-plays the scripted opponent replies, and reports only two
 * outcomes upward: `onSolved` (whole line played) and `onWrong` (a legal move
 * that isn't the solution). Illegal moves are impossible — only legal
 * destinations are offered.
 */

'use client';

import { useEffect, useRef, useState } from 'react';
import { Chess, SQUARES } from 'chess.js';
import type { Square } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { TugPuzzle } from '@/lib/tug-of-war/types';
import { evaluateTeamMove } from '@/lib/tug-of-war/validateMove';
import { orientationFromFen } from '@/lib/tug-of-war/orientation';

import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
// Shared Chesster board theme: size-relative coordinate positioning (files/ranks
// centred per 1/8 cell) + the app-wide Fritz piece set. Without it the tug board
// falls back to base.css's fixed-pixel coord offsets, which on a small board push
// every file right (h off-board) and every rank up (8 clipped). Requires the
// `chessground-board` class on the mounted div below. Matches ChessgroundBoard.tsx
// (the /database board). Supersedes the cburnett sprite import (now removed).
import '@/styles/chessground-theme.css';

/** Delay before the opponent's scripted reply auto-plays (ms). */
const OPPONENT_REPLY_DELAY = 300;

interface TugBoardProps {
  puzzle: TugPuzzle;
  /** Team accent — drives the board frame color only. `none` = no frame (pattern cards). */
  accent: 'blue' | 'orange' | 'none';
  onSolved: () => void;
  onWrong: () => void;
  /** When true the board is frozen (match over). */
  disabled?: boolean;
  /**
   * Bump after an ancestor CSS transform settles (e.g. a FLIP open animation).
   * chessground caches getBoundingClientRect(), which includes ancestor
   * transforms, and no ResizeObserver fires when a transform ends — so pieces
   * drawn mid-animation keep scaled, off-center positions until re-measured.
   */
  layoutKey?: number;
}

function computeDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  for (const sq of SQUARES) {
    const moves = chess.moves({ square: sq, verbose: true });
    if (moves.length) dests.set(sq, moves.map((m) => m.to as Key));
  }
  return dests;
}

/**
 * Map a client point to the board square under it, or null when off-board.
 * Pure 8x8 geometry over the board's bounding rect, honouring orientation.
 */
export function pointToSquare(
  x: number,
  y: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  orientation: 'white' | 'black',
): Key | null {
  const col = Math.floor(((x - rect.left) / rect.width) * 8);
  const row = Math.floor(((y - rect.top) / rect.height) * 8);
  if (!(col >= 0 && col < 8 && row >= 0 && row < 8)) return null;
  const file = orientation === 'white' ? col : 7 - col;
  const rank = orientation === 'white' ? 7 - row : row;
  return `${'abcdefgh'[file]}${rank + 1}` as Key;
}

const FRAME: Record<TugBoardProps['accent'], string> = {
  none: '',
  blue: 'ring-4 ring-blue-500 shadow-[0_0_0_2px_rgba(59,130,246,0.35)]',
  orange: 'ring-4 ring-red-500 shadow-[0_0_0_2px_rgba(239,68,68,0.35)]',
};

export default function TugBoard({ puzzle, accent, onSolved, onWrong, disabled, layoutKey }: TugBoardProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const groundRef = useRef<Api | null>(null);
  // Explicit, integer, square board size. chessground positions pieces and
  // highlights by pixel math (bounds.width / 8) but the CSS sizes squares at
  // 12.5% — if the rendered width is fractional the two disagree and pieces
  // drift off the square centers (worse toward the h-file / 1st rank as the
  // error accumulates). Flooring to a multiple of 8 forces both to resolve to
  // the same whole pixel per square. Mirrors ChessgroundBoard.tsx's explicit
  // pixel sizing.
  const [size, setSize] = useState<number>(0);
  const chessRef = useRef<Chess>(new Chess(puzzle.fen));
  /** Index into puzzle.moves of the next expected move. Even = team's turn. */
  const moveIndexRef = useRef<number>(0);
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disabledRef = useRef<boolean>(!!disabled);
  // Latest callbacks / handler, held in refs to dodge stale closures in the
  // chessground event wiring (which is attached once at init).
  const onSolvedRef = useRef(onSolved);
  const onWrongRef = useRef(onWrong);
  const handleMoveRef = useRef<(orig: Key, dest: Key) => void>(() => {});
  onSolvedRef.current = onSolved;
  onWrongRef.current = onWrong;
  disabledRef.current = !!disabled;

  const orientation: 'white' | 'black' = orientationFromFen(puzzle.fen);
  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;

  // Per-board touch layer. chessground's own touch handling counts fingers
  // screen-wide (`e.touches`) and ends drags on document-level touchend, so a
  // kid on the other board blocks or cancels this one. Instead, touch/pen are
  // handled here by pointerId, scoped to this board, and fed to chessground as
  // taps (selectSquare) — its tap-piece → tap-square flow, highlights and
  // movable.events.after stay unchanged. Mouse is left to chessground.
  const frameRef = useRef<HTMLDivElement>(null);
  const [debug, setDebug] = useState<{ active: number; lastType: string } | null>(null);
  const debugRef = useRef(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('touchdebug') !== '1') return;
    debugRef.current = true;
    setDebug({ active: 0, lastType: '-' });
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const pointers = new Map<number, Key | null>();
    const squareAt = (e: PointerEvent): Key | null => {
      const el = elRef.current;
      return el ? pointToSquare(e.clientX, e.clientY, el.getBoundingClientRect(), orientationRef.current) : null;
    };
    const report = (type: string) => {
      if (debugRef.current) setDebug({ active: pointers.size, lastType: type });
    };
    const isTouch = (e: PointerEvent) => e.pointerType === 'touch' || e.pointerType === 'pen';

    const onPointerDown = (e: PointerEvent) => {
      if (!isTouch(e)) return;
      e.preventDefault();
      pointers.set(e.pointerId, squareAt(e));
      frame.setPointerCapture?.(e.pointerId);
      report(e.pointerType);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const from = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      report(e.pointerType);
      const to = squareAt(e);
      const ground = groundRef.current;
      if (!to || !ground) return;
      // A finger slid piece → square: select the origin first, then the target.
      if (from && from !== to) ground.selectSquare(from);
      ground.selectSquare(to);
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (pointers.delete(e.pointerId)) report(e.pointerType);
    };
    // Keep touches away from chessground's board listener; preventDefault also
    // suppresses the compatibility mouse events a tap would otherwise emit.
    const onTouchStart = (e: TouchEvent) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };

    frame.addEventListener('pointerdown', onPointerDown, { capture: true });
    frame.addEventListener('pointerup', onPointerUp, { capture: true });
    frame.addEventListener('pointercancel', onPointerCancel, { capture: true });
    frame.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
    return () => {
      frame.removeEventListener('pointerdown', onPointerDown, { capture: true });
      frame.removeEventListener('pointerup', onPointerUp, { capture: true });
      frame.removeEventListener('pointercancel', onPointerCancel, { capture: true });
      frame.removeEventListener('touchstart', onTouchStart, { capture: true });
    };
  }, []);

  /** Push the current chess.js position into chessground for the team to move. */
  const renderTeamTurn = () => {
    const chess = chessRef.current;
    const ground = groundRef.current;
    if (!ground) return;
    const history = chess.history({ verbose: true });
    const last = history[history.length - 1];
    ground.set({
      fen: chess.fen(),
      orientation,
      turnColor: orientation,
      lastMove: last ? [last.from as Key, last.to as Key] : undefined,
      check: chess.isCheck(),
      movable: {
        free: false,
        color: disabledRef.current ? undefined : orientation,
        dests: disabledRef.current ? new Map() : computeDests(chess),
      },
    });
  };

  const handleMove = (orig: Key, dest: Key) => {
    if (disabledRef.current) return;
    const chess = chessRef.current;
    const moves = puzzle.moves;
    const idx = moveIndexRef.current;

    // Outcome-based validation: accept the scripted move, or any legal move that
    // delivers mate on the finishing step (beginner positions have several).
    const decision = evaluateTeamMove(chess.fen(), moves, idx, orig, dest, puzzle.alternatives);

    // Wrong move: neither the scripted move nor an alternative mate. Snap back.
    if (!decision.accepted) {
      renderTeamTurn();
      onWrongRef.current();
      return;
    }

    // Correct: apply the team's move with the resolved promotion.
    chess.move({ from: orig, to: dest, promotion: decision.promotion });
    moveIndexRef.current = idx + 1;

    // Line finished, or the played move already mates → solved.
    if (decision.solved) {
      renderTeamTurn();
      onSolvedRef.current();
      return;
    }

    // Freeze, then auto-play the opponent's scripted reply.
    const history = chess.history({ verbose: true });
    const last = history[history.length - 1];
    groundRef.current?.set({
      fen: chess.fen(),
      turnColor: orientation === 'white' ? 'black' : 'white',
      lastMove: last ? [last.from as Key, last.to as Key] : undefined,
      check: chess.isCheck(),
      movable: { free: false, dests: new Map() },
    });

    replyTimerRef.current = setTimeout(() => {
      const reply = moves[moveIndexRef.current];
      if (!reply) return;
      chess.move({
        from: reply.slice(0, 2),
        to: reply.slice(2, 4),
        promotion: reply.length > 4 ? reply[4] : undefined,
      });
      moveIndexRef.current += 1;
      if (moveIndexRef.current >= moves.length) {
        renderTeamTurn();
        onSolvedRef.current();
      } else {
        renderTeamTurn();
      }
    }, OPPONENT_REPLY_DELAY);
  };
  handleMoveRef.current = handleMove;

  // Initialize chessground once the container has real dimensions.
  useEffect(() => {
    if (!elRef.current) return;
    let raf: number;
    let timer: ReturnType<typeof setTimeout>;

    const init = () => {
      const el = elRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        groundRef.current = Chessground(el, {
          fen: chessRef.current.fen(),
          orientation,
          turnColor: orientation,
          coordinates: true,
          highlight: { lastMove: true, check: true },
          animation: { enabled: true, duration: 200 },
          draggable: { enabled: true, showGhost: true },
          selectable: { enabled: true },
          movable: {
            free: false,
            color: orientation,
            showDests: true,
            dests: computeDests(chessRef.current),
            events: { after: (orig, dest) => handleMoveRef.current(orig, dest) },
          },
        });
      } else {
        raf = requestAnimationFrame(init);
      }
    };
    timer = setTimeout(() => {
      raf = requestAnimationFrame(init);
    }, 10);

    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
      groundRef.current?.destroy();
      groundRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Chessground memoizes the board's getBoundingClientRect() and only clears it
  // on window resize. A pure layout shift — content above the board (the rope
  // WebP, fonts) settling, or Android's dynamic-viewport `vh` reflow from the
  // URL bar — pushes the board down without firing a resize, leaving the cached
  // bounds stale. Taps then map one square off, so a correct (mating) tap lands
  // on an adjacent, non-mating square and is wrongly rejected. Re-measure on any
  // document-level layout change. Mirrors ChessgroundBoard.tsx.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      groundRef.current?.redrawAll();
    });
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

  // Measure the board's container and derive an integer, square size that is a
  // clean multiple of 8, so every square is a whole number of pixels and the
  // piece/highlight positions land exactly on the square centers. Recomputes on
  // any container resize (desktop panel, iPad split, mobile) — no breakpoints.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const el = measureRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setSize(Math.floor(w / 8) * 8);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Recompute chessground's cached bounds whenever the integer size changes so
  // piece positions track the new dimensions exactly.
  useEffect(() => {
    if (size > 0) groundRef.current?.redrawAll();
  }, [size]);

  // Re-measure once the parent reports its transform has settled (see layoutKey).
  useEffect(() => {
    if (layoutKey) groundRef.current?.redrawAll();
  }, [layoutKey]);

  // Reset to a fresh puzzle whenever the puzzle identity changes.
  useEffect(() => {
    if (replyTimerRef.current) clearTimeout(replyTimerRef.current);
    chessRef.current = new Chess(puzzle.fen);
    moveIndexRef.current = 0;
    renderTeamTurn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle.id]);

  // Freeze / unfreeze when the match ends.
  useEffect(() => {
    renderTeamTurn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  // measureRef is full-width (drives the size calc); the colored frame shrinks
  // to the exact integer board size so the ring hugs the board with no gap, and
  // the board element gets explicit width/height in pixels. lineHeight:0 kills
  // the inline-block descender gap that would otherwise make the box non-square.
  return (
    <div ref={measureRef} className="w-full flex justify-center">
      <div
        ref={frameRef}
        className={`relative rounded-xl overflow-hidden bg-white/5 ${FRAME[accent]}`}
        style={{ lineHeight: 0, touchAction: 'none' }}
      >
        <div
          ref={elRef}
          className="chessground-board"
          style={{ width: size || undefined, height: size || undefined }}
        />
        {debug && (
          <div
            data-testid="tug-touchdebug"
            className="pointer-events-none absolute left-1 top-1 z-50 rounded bg-black/70 px-1.5 py-1 font-mono text-[10px] leading-tight text-white"
          >
            maxTouchPoints {navigator.maxTouchPoints ?? 0} · active {debug.active} · last{' '}
            {debug.lastType}
          </div>
        )}
      </div>
    </div>
  );
}
