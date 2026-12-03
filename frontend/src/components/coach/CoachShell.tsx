'use client';

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { motion, type PanInfo } from 'framer-motion';
import type { OnScreenKeyboard } from '@/hooks/useOnScreenKeyboard';
import {
  PLAY_COACH_MIN_PX,
  PLAY_PEEK_VAR,
  PLAY_SHEET_PAD_CSS,
  detentCss,
  detentHeights,
  playStageCss,
  snapDetent,
  type Detent,
  type SheetAction,
} from '@/lib/coach/sheet-detent';

interface CoachShellProps {
  /** The context bar. */
  bar: React.ReactNode;
  /** Over the board (the play strip's coach row); hidden while the sheet is full. With `peekPx` it flexes into what the board leaves. */
  above?: React.ReactNode;
  /** The board, fluid: it fills the stage's free square. */
  board: React.ReactNode;
  /** Under the board (move strip, the student's row); hidden while the sheet is full. */
  below?: React.ReactNode;
  /** px that `above` + `below` take, so peek leaves the board the full width. */
  stageChrome: number;
  /**
   * Play: the peek hugs its content, the board's box is sized by
   * `playStageCss` and the coach row (`above`) takes the rest. The shell
   * measures the content at peek; this (px, without the bottom pad) is the
   * fallback until it has.
   */
  peekPx?: number;
  detent: Detent;
  onSheet: (action: SheetAction) => void;
  /** The coach: the chat in its peek / thread view. */
  sheet: React.ReactNode;
  /** iOS does not resize the page for the keyboard: the shell pins itself to what is left. */
  keyboard: OnScreenKeyboard;
}

/**
 * The coach on phones and portrait tablets (< 1024px): context bar, a
 * full-bleed board, and the coach as a bottom sheet with three detents. All
 * sizing is CSS (dvh, container units, the detents' calc()); a drag measures
 * the shell once, at release, to pick the detent. The one exception is the
 * play peek: its content (action bar, composer, voice notice) is measured into
 * `--coach-play-peek`, so the board gives way and the buttons stay whole.
 */
export default function CoachShell({
  bar,
  above,
  board,
  below,
  stageChrome,
  peekPx,
  detent,
  onSheet,
  sheet,
  keyboard,
}: CoachShellProps) {
  const t = useTranslations('coach');
  const shellRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const full = detent === 'full';
  const play = peekPx !== undefined;
  const playPeek = play && detent === 'peek';

  // The play peek's content, measured at peek (border + grabber + content, without the bottom pad).
  // Kept with the fallback it was taken under: a new fallback («Чат» toggled elsewhere) drops it.
  const [measured, setMeasured] = useState<{ px: number; fallback: number } | null>(null);
  const playPeekPx = play ? (measured?.fallback === peekPx ? measured.px : peekPx) : undefined;

  useLayoutEffect(() => {
    const sheetEl = sheetRef.current;
    const content = contentRef.current;
    if (!playPeek || !sheetEl || !content || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const px = Math.ceil(sheetEl.clientTop + content.offsetTop + content.offsetHeight);
      if (px > 0) setMeasured((m) => (m?.px === px && m.fallback === peekPx ? m : { px, fallback: peekPx! }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    return () => ro.disconnect();
  }, [playPeek, peekPx]);

  // While dragged the sheet follows the finger in px; released it snaps to a detent.
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const dragStart = useRef(0);
  const dragged = useRef(false);

  const heights = useCallback(() => {
    const shell = shellRef.current;
    const barEl = shell?.firstElementChild as HTMLElement | null;
    // The play peek's bottom pad holds the safe area: only the page knows it.
    const pad = play && sheetRef.current ? parseFloat(getComputedStyle(sheetRef.current).paddingBottom) || 0 : 0;
    return detentHeights({
      height: shell?.clientHeight ?? 0,
      width: shell?.clientWidth ?? 0,
      bar: barEl?.offsetHeight ?? 0,
      stageChrome: full ? 0 : stageChrome,
      peekPx: playPeekPx === undefined ? undefined : playPeekPx + pad,
    });
  }, [full, stageChrome, play, playPeekPx]);

  const onPanStart = () => {
    dragged.current = true;
    dragStart.current = sheetRef.current?.getBoundingClientRect().height ?? 0;
    setDragHeight(dragStart.current);
  };
  const onPan = (_e: PointerEvent, info: PanInfo) => {
    const max = heights().full;
    setDragHeight(Math.max(0, Math.min(max, dragStart.current - info.offset.y)));
  };
  const onPanEnd = (_e: PointerEvent, info: PanInfo) => {
    const released = Math.max(0, dragStart.current - info.offset.y);
    onSheet({ type: 'snap', detent: snapDetent(released, info.velocity.y, heights()) });
    setDragHeight(null);
  };

  const css = detentCss(stageChrome, peekPx);

  return (
    <div
      ref={shellRef}
      data-keyboard-managed
      className="coach-shell fixed inset-x-0 top-0 z-[45] flex h-[100dvh] flex-col overflow-hidden bg-(--coach-bg) [container-type:size]"
      style={{
        ...(keyboard.open ? { top: keyboard.top, height: keyboard.height } : {}),
        ...(playPeekPx === undefined ? {} : { [PLAY_PEEK_VAR]: `${playPeekPx}px` }),
      }}
      // z-45: over the app's fixed sync dot (z-40), under sheets and dialogs (z-60+).
      data-testid="coach-shell"
      data-detent={detent}
    >
      {bar}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {!full &&
          (play ? (
            <div className="flex flex-1 flex-col overflow-hidden" style={{ minHeight: PLAY_COACH_MIN_PX }}>
              {above}
            </div>
          ) : (
            above
          ))}
        <div
          className={`relative min-h-0 ${play ? '' : 'flex-1'}`}
          // Play: a fixed box, so a long remark never resizes the board mid-move; the sheet's half and full shrink it.
          style={play ? { height: playStageCss(peekPx).board } : undefined}
          data-testid="coach-board-box"
        >
          {board}
          {full && (
            // The pinned mini-board: one tap brings the board back.
            <button
              type="button"
              onClick={() => onSheet({ type: 'mini_board_tap' })}
              aria-label={t('showBoard')}
              data-testid="mini-board"
              className="absolute inset-0 z-10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--coach-accent)"
            />
          )}
        </div>
        {!full && below}
      </div>

      <section
        ref={sheetRef}
        aria-label={t('coachLabel')}
        className={`relative z-10 flex shrink-0 flex-col overflow-hidden rounded-t-[22px] border-t border-(--coach-border) bg-(--coach-surface) pb-[env(safe-area-inset-bottom)] shadow-(--coach-shadow) ${
          dragHeight === null ? 'coach-sheet-glide' : ''
        }`}
        style={{
          height: dragHeight === null ? css[detent] : dragHeight,
          // Play: the action bar keeps clear of the browser's bottom toolbar.
          paddingBottom: play ? PLAY_SHEET_PAD_CSS : undefined,
        }}
        data-testid="coach-sheet"
      >
        <motion.button
          type="button"
          onPanStart={onPanStart}
          onPan={onPan}
          onPanEnd={onPanEnd}
          onPointerDown={() => {
            dragged.current = false;
          }}
          onClick={() => {
            // The click that ends a drag is not a tap.
            if (!dragged.current) onSheet({ type: 'toggle' });
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              onSheet({ type: 'expand' });
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onSheet({ type: 'collapse' });
            }
          }}
          aria-label={detent === 'peek' ? t('sheetExpand') : t('sheetCollapse')}
          aria-expanded={detent !== 'peek'}
          data-testid="sheet-grabber"
          className={`flex ${play && detent === 'peek' ? 'h-5' : 'h-11'} w-full shrink-0 touch-none cursor-grab items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--coach-accent) active:cursor-grabbing`}
        >
          <span className="h-[5px] w-[38px] rounded-full bg-(--coach-grabber)" aria-hidden />
        </motion.button>
        {/* Play peek: the content keeps its natural height (measured above); the sheet grows to it. */}
        <div ref={contentRef} className={playPeek ? 'shrink-0' : 'min-h-0 flex-1'} data-testid="coach-sheet-content">
          {sheet}
        </div>
      </section>
    </div>
  );
}
