'use client';

import { useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import TugBoard from '@/components/tug-of-war/TugBoard';
import { useHydrated } from '@/hooks/useHydrated';
import CardBoard from './CardBoard';
import { fetchProveItems, isExerciseSpec, oneMoveMode, PROVE_COUNT, tapMatches, type CardProveSpec, type ProveItem } from './prove';
import { initSession, passed, score, sessionReducer } from './session';
import type { CardLang, PatternCard as Card } from './types';
import styles from './pattern-cards.module.css';

const FILES = 'abcdefgh';
const GROW_MS = 420;
/** Hold on the example position before the pieces slide into puzzle 1. */
const MORPH_DELAY_MS = 450;
/** Pause after a solved puzzle before the next one. */
const NEXT_DELAY_MS = 700;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Animate `el` from `from` (the grid card) to where it sits now, or the reverse. */
function flip(el: HTMLElement, from: DOMRect | null, reverse = false): Promise<void> {
  if (typeof el.animate !== 'function') return Promise.resolve();
  const to = el.getBoundingClientRect();
  const frames: Keyframe[] =
    from && !reducedMotion()
      ? [
          {
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transform: 'none' },
        ]
      : [{ opacity: 0 }, { opacity: 1 }];
  const anim = el.animate(reverse ? frames.reverse() : frames, {
    duration: reducedMotion() ? 120 : GROW_MS,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    fill: 'forwards',
  });
  return anim.finished.then(
    () => undefined,
    () => undefined,
  );
}

interface TapBoardProps {
  fen: string;
  arrows: [string, string][];
  marks?: string[];
  label: string;
  onTap: (sq: string) => void;
}

/** A static diagram with a tap target on every square. */
function TapBoard({ fen, arrows, marks = [], label, onTap }: TapBoardProps) {
  return (
    <div className={styles.checkBoard}>
      <CardBoard fen={fen.split(' ')[0]} arrows={arrows} marks={marks} label={label} />
      <div className={styles.squares}>
        {Array.from({ length: 64 }, (_, i) => {
          const sq = `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;
          return <button key={sq} type="button" aria-label={sq} data-square={sq} onClick={() => onTap(sq)} />;
        })}
      </div>
    </div>
  );
}

interface ProveSessionProps {
  card: Card;
  lang: CardLang;
  spec: CardProveSpec;
  /** Puzzle ids this card already dealt (a new attempt gets a new set). */
  served: string[];
  /** Earned cards so far, and the deck size, for "Earned · N/190". */
  earned: number;
  total: number;
  /** The grid card's current rect, for the grow / shrink animation. */
  originRect: () => DOMRect | null;
  /** The five puzzles are done. */
  onDone: (passed: boolean) => void;
  /** Session closed; `reread` = show the card's idea again. */
  onClose: (served: string[], reread: boolean) => void;
}

/** Full-screen "Prove it" session that grows out of a pattern card. */
export default function ProveSession({ card, lang, spec, served, earned, total, originRect, onDone, onClose }: ProveSessionProps) {
  const t = useTranslations('patternCards.prove');
  const hydrated = useHydrated();
  const [s, dispatch] = useReducer(sessionReducer, served, (ids) => initSession(ids, !isExerciseSpec(spec) && !!spec.check));
  const [fetchKey, setFetchKey] = useState(0);
  const [morphed, setMorphed] = useState(false);
  const [landed, setLanded] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const servedRef = useRef(s.served);
  useEffect(() => {
    servedRef.current = s.served;
  }, [s.served]);
  const title = card.title[lang];
  const text = card.text[lang];
  const check = isExerciseSpec(spec) ? undefined : spec.check;
  const prompts = isExerciseSpec(spec) ? spec.prompts : null;

  // Puzzles load while the check question is up. Each retry skips everything served.
  useEffect(() => {
    let live = true;
    fetchProveItems(spec, servedRef.current, fetch, oneMoveMode(card.card_id)).then((puzzles) => {
      if (live) dispatch(puzzles ? { type: 'FETCH_OK', puzzles } : { type: 'FETCH_ERROR' });
    });
    return () => {
      live = false;
    };
  }, [spec, fetchKey, card.card_id]);

  // Grow from the grid card; lock the page behind; focus the close button.
  useLayoutEffect(() => {
    if (!hydrated || !panelRef.current) return;
    // The board initialises mid-grow, measuring itself while scaled; re-measure once the panel lands.
    void flip(panelRef.current, originRect()).then(() => setLanded((n) => n + 1));
    closeRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // The example position slides into puzzle 1 once the board is up.
  const playing = s.phase === 'play' && s.fetch === 'ok';
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => setMorphed(true), MORPH_DELAY_MS);
    return () => clearTimeout(id);
  }, [playing]);

  useEffect(() => {
    if (!s.settled) return;
    const id = setTimeout(() => dispatch({ type: 'NEXT' }), NEXT_DELAY_MS);
    return () => clearTimeout(id);
  }, [s.settled]);

  const won = passed(s);
  useEffect(() => {
    if (s.phase === 'done') onDone(won);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase]);

  const close = async (reread = false) => {
    if (closing.current) return;
    closing.current = true;
    if (panelRef.current) await flip(panelRef.current, originRect(), true);
    onClose(servedRef.current, reread);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      void close();
      return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!hydrated) return null;

  const example: ProveItem = { id: `example:${card.card_id}`, fen: `${card.fen} w - - 0 1`, moves: [], rating: 0, themes: [] };
  const puzzle = playing && morphed ? s.puzzles[s.index] : example;
  const showingPuzzle = puzzle !== example;
  const diagram = <CardBoard fen={card.fen!} arrows={card.board.arrows} marks={card.board.marks} label={t('exampleLabel', { title })} />;

  let status: string;
  if (s.phase === 'check' && check) status = s.checkMisses > 0 ? t('checkWrong') : check.prompt[lang];
  else if (s.phase === 'done') status = won ? t('passed', { earned, total }) : t('failed', { score: score(s), total: PROVE_COUNT });
  else if (s.fetch === 'loading') status = t('loading');
  else if (s.fetch === 'error') status = t('error');
  else if (s.settled) status = t('solved');
  else if (s.missed && !s.example) status = t(puzzle.tap ? 'wrongTap' : 'wrong');
  else if (showingPuzzle && puzzle.tap && prompts) status = prompts.tap?.[lang] ?? title;
  else {
    status = puzzle.fen.split(' ')[1] === 'b' ? t('blackToMove') : t('whiteToMove');
    if (showingPuzzle && prompts) status += ` · ${prompts.move[lang]}`;
  }
  // A settled tap exercise frames the answer: the square, or every square of the file.
  const tapMarks = (tap: string) => (tap.length === 1 ? [1, 2, 3, 4, 5, 6, 7, 8].map((r) => `${tap}${r}`) : [tap]);

  return createPortal(
    <div className={styles.backdrop} data-testid="prove-session">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('dialogLabel', { title })}
        onKeyDown={onKeyDown}
        className={`${styles.card} ${styles.prove}`}
        data-level={card.level}
        data-lang={lang}
      >
        <div className={styles.proveTop}>
          <span className={styles.proveCode}>{card.card_id}</span>
          <ol className={styles.dots} aria-label={t('progress', { done: s.results.length, total: PROVE_COUNT })} data-testid="prove-dots">
            {Array.from({ length: PROVE_COUNT }, (_, i) => (
              <li key={i} data-result={s.results[i] ?? (i === s.index && s.phase === 'play' ? 'current' : 'todo')} />
            ))}
          </ol>
          <button ref={closeRef} type="button" onClick={() => void close()} aria-label={t('close')} className={styles.iconBtn}>
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <h2 className={styles.proveTitle}>{title}</h2>

        <div className={styles.proveBoard}>
          {s.phase === 'check' && check ? (
            <div key={s.checkMisses} className={s.checkMisses > 0 ? styles.shake : undefined}>
              <TapBoard
                fen={card.fen!}
                arrows={card.board.arrows}
                label={t('exampleLabel', { title })}
                onTap={(square) => dispatch({ type: 'CHECK_TAP', square, answer: check.answer })}
              />
            </div>
          ) : s.phase === 'done' ? (
            <div className={won ? styles.shine : undefined} data-testid="prove-diagram">{diagram}</div>
          ) : s.fetch === 'error' ? (
            <div className={styles.proveError} data-testid="prove-error">
              <p>{t('error')}</p>
              <button
                type="button"
                className={styles.proveBtn}
                onClick={() => {
                  dispatch({ type: 'FETCH_START' });
                  setFetchKey((k) => k + 1);
                }}
              >
                {t('retry')}
              </button>
            </div>
          ) : (
            <div className={styles.boardStack}>
              {showingPuzzle && puzzle.tap ? (
                <TapBoard
                  key={puzzle.id}
                  fen={puzzle.fen}
                  arrows={[]}
                  marks={s.settled ? tapMarks(puzzle.tap) : []}
                  label={prompts?.tap?.[lang] ?? title}
                  onTap={(square) => {
                    if (!s.settled) dispatch({ type: tapMatches(puzzle.tap!, square) ? 'SOLVED' : 'WRONG' });
                  }}
                />
              ) : (
                <TugBoard
                  puzzle={puzzle}
                  layoutKey={landed}
                  accent="none"
                  disabled={!showingPuzzle || s.settled}
                  onSolved={() => dispatch({ type: 'SOLVED' })}
                  onWrong={() => dispatch({ type: 'WRONG' })}
                />
              )}
              {s.example && <div className={styles.exampleLayer} data-testid="prove-example">{diagram}</div>}
            </div>
          )}
        </div>

        {showingPuzzle && puzzle.source && s.phase === 'play' && (
          <p className={styles.proveSource} data-testid="prove-source">{puzzle.source}</p>
        )}
        <p className={styles.proveStatus} role="status" data-testid="prove-status">{status}</p>

        {s.phase === 'play' && s.fetch === 'ok' && (
          <div className={styles.proveActions}>
            <button
              type="button"
              aria-pressed={s.example}
              onClick={() => dispatch({ type: 'TOGGLE_EXAMPLE' })}
              className={styles.ghostBtn}
              data-hint={s.hint}
            >
              {s.example ? t('backToPuzzle') : t('showExample')}
            </button>
            {s.missed && !s.settled && (
              <button type="button" onClick={() => dispatch({ type: 'NEXT' })} className={styles.proveBtn}>
                {s.results.length >= PROVE_COUNT ? t('finish') : t('next')}
              </button>
            )}
          </div>
        )}

        {s.phase === 'done' && (
          <div className={styles.proveActions}>
            <button type="button" onClick={() => void close(!won)} className={styles.proveBtn}>
              {won ? t('backToDeck') : t('reread')}
            </button>
          </div>
        )}

        {s.phase !== 'done' && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)} className={styles.ideaToggle}>
            <span className={expanded ? undefined : styles.clamp}>{text.idea}</span>
            <span className={styles.ideaMore}>{expanded ? t('less') : t('more')}</span>
          </button>
        )}
        {expanded && s.phase !== 'done' && (
          <div className={styles.ideaFull}>
            <p className={styles.body}>{text.body}</p>
            {(text.tips ?? []).map(([label, items]) => (
              <div key={label}>
                <div className={styles.lab}>{label}</div>
                <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
