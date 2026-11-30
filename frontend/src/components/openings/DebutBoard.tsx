'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { Box } from '@mui/material';
import ChessgroundBoard from '@/components/chess/ChessgroundBoard';
import {
  CBResetIcon,
  CBGoToStartIcon,
  CBPreviousMoveIcon,
  CBNextMoveIcon,
  CBGoToEndIcon,
  CBFlipBoardIcon,
} from '@/components/icons/ChessBaseNavIcons';
import { Chess, Square } from 'chess.js';
import { useLocalStorage } from 'usehooks-ts';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { debutBoardSize } from '@/lib/debutBoardSize';
import { FORK_ALT_COLOR } from '@/lib/variationFork';
import {
  BOARD_THEMES,
  getCurrentThemeColors,
  DEFAULT_BOARD_SHOW_COORDINATE,
  DEFAULT_BOARD_ANIMATION_DURATION,
} from '@/lib/setting/helper';

// ─── Types ───

interface DebutBoardProps {
  fen: string;
  orientation: 'white' | 'black';
  onMove: (from: string, to: string, piece: string, newFen: string, moveSan: string, moveUci: string) => void;
  customArrows?: Array<{ from: Key; to: Key; brush: string }>;
  onReset: () => void;
  onGoToStart: () => void;
  onPrev: () => void;
  onNext: () => void;
  onGoToEnd: () => void;
  onFlip: () => void;
  /** Round symbol badge pinned to a square's top-right corner (e.g. `!!` on the last move's destination). */
  squareBadge?: SquareBadge | null;
  /** Width (px) taken beside the board, e.g. by the eval bar; shrinks it on phones. */
  reservedWidth?: number;
  /** Presentational auto-shapes drawn on the board (e.g. variation-fork arrows). */
  extraAutoShapes?: DrawShape[];
  /** Small count badge on the Next button (continuations at a variation fork). */
  nextBadgeCount?: number;
}

export interface SquareBadge {
  square: string;
  symbol: string;
  color: string;
}

function SquareBadgeOverlay({ badge, orientation, boardSize }: { badge: SquareBadge; orientation: 'white' | 'black'; boardSize: number }) {
  const file = badge.square.charCodeAt(0) - 97;
  const rank = Number(badge.square[1]) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  const sq = boardSize / 8;
  const size = Math.round(sq * 0.42);
  const clamp = (v: number) => Math.min(Math.max(v, 0), boardSize - size);
  return (
    <Box
      data-testid="square-badge"
      aria-hidden
      sx={{
        position: 'absolute',
        left: clamp((col + 1) * sq - size * 0.7),
        top: clamp(row * sq - size * 0.3),
        width: size,
        height: size,
        borderRadius: '50%',
        bgcolor: badge.color,
        color: '#fff',
        fontSize: Math.round(size * 0.5),
        fontWeight: 700,
        lineHeight: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
        pointerEvents: 'none',
        zIndex: 3,
      }}
    >
      {badge.symbol}
    </Box>
  );
}

// ─── Component ───

export default function DebutBoard({
  fen, orientation, onMove, customArrows = [],
  onReset, onGoToStart, onPrev, onNext, onGoToEnd, onFlip, squareBadge, reservedWidth = 0,
  extraAutoShapes, nextBadgeCount,
}: DebutBoardProps) {
  const t = useTranslations('debut.explorer.board');
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1024);

  const [showCoordinates] = useLocalStorage<boolean>('board_show_coordinates', DEFAULT_BOARD_SHOW_COORDINATE);
  const [animationDuration] = useLocalStorage<number>('board_ui_animation_duration', DEFAULT_BOARD_ANIMATION_DURATION);

  // Responsive board size
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const boardSize = useMemo(() => debutBoardSize(windowWidth, reservedWidth), [windowWidth, reservedWidth]);

  // Handle chessground move
  const handleMove = useCallback((from: Key, to: Key, promotion?: 'q' | 'r' | 'b' | 'n') => {
    try {
      const game = new Chess(fen);
      const move = game.move({
        from,
        to,
        promotion: promotion ?? 'q', // Board picks the piece; queen by default.
      });
      if (move) {
        onMove(from, to, move.piece, game.fen(), move.san, move.from + move.to);
      }
    } catch (err) {
      console.error('Invalid move:', err);
    }
  }, [fen, onMove]);

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
      style={{ ['--cg-animation-duration' as any]: `${animationDuration}ms` }}
    >
      <Box sx={{ position: 'relative', lineHeight: 0 }}>
        <ChessgroundBoard
          fen={fen}
          orientation={orientation}
          boardSize={boardSize}
          onMove={handleMove}
          arrows={customArrows}
          extraAutoShapes={extraAutoShapes}
          showCoordinates={showCoordinates}
          animationDuration={animationDuration}
          movable={true}
        />
        {squareBadge && <SquareBadgeOverlay badge={squareBadge} orientation={orientation} boardSize={boardSize} />}
      </Box>

      {/* Board Control Bar — matches Analysis board exactly */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: 'rgba(255,255,255,0.95)',
          borderRadius: 0,
          height: 38,
          width: boardSize,
          overflow: 'hidden',
        }}
      >
        {[
          { icon: <CBResetIcon sx={{ width: 22, height: 22 }} />, onClick: onReset, title: t('reset'), flex: 1 },
          { icon: <CBGoToStartIcon sx={{ width: 18, height: 14 }} />, onClick: onGoToStart, title: t('goToStart'), flex: 1 },
          { icon: <CBPreviousMoveIcon sx={{ width: 14, height: 15 }} />, onClick: onPrev, title: t('prevMove'), flex: 1.42 },
          { icon: <CBNextMoveIcon sx={{ width: 14, height: 15 }} />, onClick: onNext, title: t('nextMove'), flex: 1.42, badge: nextBadgeCount },
          { icon: <CBGoToEndIcon sx={{ width: 18, height: 14 }} />, onClick: onGoToEnd, title: t('goToEnd'), flex: 1 },
          { icon: <CBFlipBoardIcon sx={{ width: 26, height: 22 }} />, onClick: onFlip, title: t('flip'), flex: 1 },
        ].map((btn: { icon: React.ReactNode; onClick: () => void; title: string; flex: number; badge?: number }, i) => (
          <Box
            key={i}
            onClick={btn.onClick}
            title={btn.title}
            sx={{
              flex: btn.flex,
              height: 38,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              cursor: 'pointer',
              userSelect: 'none',
              color: 'text.secondary',
              padding: '5px',
              transition: 'background-color 0.15s, color 0.15s',
              '&:hover': {
                backgroundColor: 'rgba(31,41,55,0.06)',
                color: 'text.primary',
              },
            }}
          >
            {btn.icon}
            {btn.badge ? (
              <Box
                component="span"
                data-testid="next-badge"
                aria-hidden
                sx={{
                  position: 'absolute',
                  top: 4,
                  left: 'calc(50% + 6px)',
                  minWidth: 14,
                  height: 14,
                  px: '3px',
                  borderRadius: '7px',
                  bgcolor: FORK_ALT_COLOR,
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 700,
                  lineHeight: '14px',
                  textAlign: 'center',
                  boxSizing: 'border-box',
                }}
              >
                {btn.badge}
              </Box>
            ) : null}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
