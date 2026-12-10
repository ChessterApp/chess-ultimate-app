'use client';

import React, { useEffect, useCallback, useState, useMemo, useReducer, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, useUser } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSubscription } from '@/hooks/useSubscription';
import { useCoachBoard } from '@/hooks/useCoachBoard';
import useOnScreenKeyboard from '@/hooks/useOnScreenKeyboard';
import useMediaQuery from '@/hooks/useMediaQuery';
import { useChromeVisibility } from '@/components/ChromeVisibilityContext';
import CoachBoard from '@/components/coach/CoachBoard';
import CoachDialog from '@/components/coach/CoachDialog';
import CoachChat, { type CoachChatHandle } from '@/components/coach/CoachChat';
import LoadingScreen from '@/components/LoadingScreen';
import UpgradePrompt from '@/components/UpgradePrompt';
import CoachPaywallPreview from '@/components/coach/CoachPaywallPreview';
import type { BoardAction, GameResult } from '@/types/coach';
import type { OpenedGame } from '@/components/openings/GameViewerPanel';
import { parseGamePgn } from '@/components/openings/GameViewerPanel';
import CoachSessions from '@/components/coach/CoachSessions';
import PlayStrip, { PlayActionBar, PlayCoachRow, PlayStudentRow, ViewingStrip, moveLabel } from '@/components/coach/PlayStrip';
import { gamePlyBase, gameStartBoard } from '@/lib/coach/game-origin';
import CoachShell from '@/components/coach/CoachShell';
import ContextBar from '@/components/coach/ContextBar';
import MoveStrip from '@/components/coach/MoveStrip';
import GameNotation from '@/components/coach/GameNotation';
import PlaySetupSheet from '@/components/coach/PlaySetupSheet';
import PuzzleFlow, { usePuzzleStep } from '@/components/coach/PuzzleFlow';
import MomentsFlow, { useMomentsFlow } from '@/components/coach/MomentsFlow';
import { currentMoment } from '@/lib/coach/moments-flow';
import type { ReviewMomentsSummary } from '@/lib/coach/tool-summary';
import { VerdictBadge, VerdictToast } from '@/components/coach/VerdictBadge';
import ViewerTabsSheet from '@/components/coach/ViewerTabsSheet';
import ViewerMoveList from '@/components/coach/ViewerMoveList';
import { coachApi, CoachApiError, SESSION_NOT_FOUND, type BoardRecord, type GameStateView } from '@/lib/coach/boards-api';
import { clearSessionId, loadSessionId, saveSessionId } from '@/lib/coach/session-storage';
import { coachMode, currentMode, initialCoachMode } from '@/lib/coach/coach-mode';
import { screenEcho } from '@/lib/coach/screen-echo';
import { invalidateAfter } from '@/lib/cache/invalidation';
import { coachRemark, movesWentBack, moveVerdict, rematchOptions, type GameStartOptions, type MoveVerdict } from '@/lib/coach/play';
import {
  applyTabActions,
  EMPTY_ANNOTATIONS,
  positionAfter,
  routeBoardActions,
  type ViewerAnnotations,
} from '@/lib/coach/route-board-actions';
import {
  MOVE_STRIP_PX,
  PLAY_COACH_MIN_PX,
  PLAY_COMPOSER_PX,
  PLAY_PEEK_PX,
  PLAY_STUDENT_ROW_PX,
  playStageCss,
  sheetReducer,
} from '@/lib/coach/sheet-detent';
import { sanMoves } from '@/lib/coach/move-strip';
import { gameViewFromBoard, keepsLocalBoard } from '@/lib/coach/game-restore';
import { coachErrorText } from '@/lib/coach/coach-errors';
import type { Key } from 'chessground/types';
import { startWithRetry } from '@/lib/coach/game-start';

/** Rebuild an OpenedGame tab from a persisted master_game board, or a finished game against the coach. */
function openedGameFromBoard(b: BoardRecord, labels: { you: string; coach: string }): OpenedGame | null {
  if (!b.pgn) return null;
  const gs = (b.game_state ?? null) as Record<string, unknown> | null;
  if (b.kind === 'game') {
    // A live game is played on the study board, not shown as a tab.
    if (!gs || gs.status !== 'finished') return null;
  } else if (b.kind !== 'master_game') {
    return null;
  }
  const src = (b.source ?? {}) as Record<string, unknown>;
  let parsed: ReturnType<typeof parseGamePgn>;
  try {
    parsed = parseGamePgn(b.pgn);
  } catch {
    return null;
  }
  if (b.kind === 'game' && gs) {
    const studentWhite = gs.student_color === 'white';
    return {
      id: b.id,
      white: studentWhite ? labels.you : labels.coach,
      black: studentWhite ? labels.coach : labels.you,
      result: String(gs.result ?? ''),
      pgn: b.pgn,
      moves: parsed.moves,
      fens: parsed.fens,
      startingFen: parsed.startingFen,
      source: 'coach_game',
    };
  }
  return {
    id: b.id,
    white: String(src.white ?? b.title.split(' vs ')[0] ?? ''),
    black: String(src.black ?? b.title.split(' vs ')[1] ?? ''),
    whiteElo: typeof src.white_elo === 'number' ? src.white_elo : undefined,
    blackElo: typeof src.black_elo === 'number' ? src.black_elo : undefined,
    result: String(src.result ?? ''),
    eco: typeof src.eco === 'string' ? src.eco : undefined,
    date: typeof src.date === 'string' ? src.date : undefined,
    event: typeof src.event === 'string' ? src.event : undefined,
    pgn: b.pgn,
    moves: parsed.moves,
    fens: parsed.fens,
    startingFen: parsed.startingFen,
    source: typeof src.kind === 'string' ? src.kind : 'twic',
  };
}

// Piece animation on the game board (Alexander's list, 26.10, item 7): the student's move, then the engine's
// reply, each animated; the speed is the student's setting, kept in the browser.
export const ANIMATION_KEY = 'coachBoardAnimationMs';
export const DEFAULT_ANIMATION_MS = 250;
export function readAnimationMs(): number {
  if (typeof window === 'undefined') return DEFAULT_ANIMATION_MS;
  try {
    const raw = window.localStorage.getItem(ANIMATION_KEY);
    if (raw === null) return DEFAULT_ANIMATION_MS;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_ANIMATION_MS;
  } catch {
    return DEFAULT_ANIMATION_MS;
  }
}

export default function CoachPage() {
  const { isSignedIn, isLoaded, getToken, userId } = useAuth();
  const { user } = useUser();
  const subscription = useSubscription();
  const router = useRouter();
  const t = useTranslations('coach');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  // Server-side board (tab) ids: the study board the hook renders, and the
  // master-game tabs keyed by their board id. Restored from Hermes on load.
  const [studyBoardId, setStudyBoardId] = useState<string | null>(null);
  const restoredSessionRef = useRef<string | null>(null);

  const board = useCoachBoard();

  // What the board is doing (explore / play / puzzle / viewer): one reducer.
  // The viewer's tab id is the active game tab.
  const [modeState, dispatchMode] = useReducer(coachMode, initialCoachMode);
  const mode = currentMode(modeState);
  // «Моменты»: the game review being replayed on the study board (the board's own position stays underneath).
  const [review, setReview] = useState<ReviewMomentsSummary | null>(null);
  const moments = useMomentsFlow(review);
  const momentsOn = modeState.base === 'moments' && review !== null;
  const momentFen = momentsOn ? moments.board?.fen ?? null : null;
  const activeGameId = modeState.viewerId;
  const setActiveGameId = useCallback(
    (id: string | null) => dispatchMode(id ? { type: 'view_tab', id } : { type: 'view_study' }),
    [],
  );

  // Game tabs state (ids are server board ids)
  const [openedGames, setOpenedGames] = useState<OpenedGame[]>([]);
  const [gameMoveIndices, setGameMoveIndices] = useState<Record<string, number>>({});
  // The coach's arrows / highlights on each game tab (routed by board_id).
  const [tabAnnotations, setTabAnnotations] = useState<Record<string, ViewerAnnotations>>({});

  // A game against the coach, played on the study board (see PlayStrip).
  const [game, setGame] = useState<GameStateView | null>(null);
  const [gameThinking, setGameThinking] = useState(false);
  const [gameDialogOpen, setGameDialogOpen] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  const [lastGameOptions, setLastGameOptions] = useState<GameStartOptions | null>(null);
  // The coach's latest remark in the game, one line, for the play strip's bubble.
  const [coachLine, setCoachLine] = useState<string | null>(null);
  const [verdictToast, setVerdictToast] = useState<MoveVerdict | null>(null);
  // The composer is swapped for the game's action bar; «Чат» brings it back.
  const [playChatOpen, setPlayChatOpen] = useState(false);
  const gameRef = useRef<GameStateView | null>(null);
  const [animationMs, setAnimationMs] = useState<number>(DEFAULT_ANIMATION_MS);
  const animationMsRef = useRef(animationMs);
  animationMsRef.current = animationMs;
  useEffect(() => { setAnimationMs(readAnimationMs()); }, []);
  const animTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The position shown for the first step of an animated pair (the student's move before the engine's reply, or the
  // start before the engine's first move) — display only: the board's history stays at the game's end, so nothing
  // else (the viewing strip, view_ply, the voice model's position) takes the step for browsing (audit 26.10).
  const [shownFen, setShownFen] = useState<string | null>(null);
  const stopAnimation = useCallback(() => {
    if (animTimerRef.current) { clearTimeout(animTimerRef.current); animTimerRef.current = null; }
    setShownFen(null);
  }, []);
  useEffect(() => () => { if (animTimerRef.current) clearTimeout(animTimerRef.current); }, []);
  // The earlier position of the game the student browsed to with the move buttons (26.10): the game itself
  // goes on; a move by hand is not taken there; the coach is told what is shown.
  // A side line of the game (taken back, kept in the notation) shown on the board: which one and how far (26.10).
  const [viewingVariation, setViewingVariation] = useState<{ index: number; count: number } | null>(null);
  const viewPly = !viewingVariation && game && board.fens.length > 1 && board.moveIndex >= 0 && board.moveIndex < board.fens.length - 1
    ? board.moveIndex : null;  // a finished game can be browsed and continued from too (audit 26.10)
  const viewPlyRef = useRef<number | null>(viewPly);
  viewPlyRef.current = viewPly;
  const variationAt = viewingVariation && game?.variations?.[viewingVariation.index] ? game.variations[viewingVariation.index].at_ply : 0;
  const variationLine = useMemo(
    () => (viewingVariation && game?.variations?.[viewingVariation.index]
      ? [...game.moves.slice(0, variationAt), ...game.variations[viewingVariation.index].moves]
      : null),
    [viewingVariation, game, variationAt],
  );
  // Where on the side line the board is (◀ ▶ move along it): its moves shown so far, 0 = still on the main line part.
  const variationCount = viewingVariation ? Math.max(0, board.moveIndex - variationAt) : 0;
  const viewLine = variationLine ? variationLine.slice(0, Math.max(0, board.moveIndex)) : null;
  const viewingVariationRef = useRef(viewingVariation);
  viewingVariationRef.current = viewingVariation;
  const viewLineRef = useRef<string[] | null>(viewLine);
  viewLineRef.current = viewLine;
  // applyGameView, for the board actions handled above it (a `game` action from the coach).
  const applyGameViewRef = useRef<((view: GameStateView) => void) | null>(null);
  gameRef.current = game;
  const gameLive = game?.status === 'playing';
  const chatRef = useRef<CoachChatHandle>(null);

  // ≥ 1024px keeps the split desktop layout (P4 redesigns it); below it the
  // immersive CoachShell, sized by CSS alone. Only the media query is read.
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  // The coach is a focus mode on phones: no app NavBar or bottom tab bar while
  // it is open, exit with ✕ (both bars are md:hidden — the desktop is untouched).
  const keyboard = useOnScreenKeyboard();
  const { setChromeHidden } = useChromeVisibility();
  useEffect(() => {
    setChromeHidden(true);
    return () => setChromeHidden(false);
  }, [setChromeHidden]);

  // The mobile coach sheet: peek / half / full (see lib/coach/sheet-detent.ts).
  const [sheetDetent, dispatchSheet] = useReducer(sheetReducer, 'peek');
  // A game, a puzzle or a viewed game starting (or ending) shows the board.
  useEffect(() => dispatchSheet({ type: 'mode_changed' }), [mode]);
  const [tabsOpen, setTabsOpen] = useState(false);

  const snapTo8 = (size: number) => Math.floor(size / 8) * 8;

  // Beside the chat the board gets 55% of what the sidebar leaves, so on a
  // desktop its size follows that area, not the window: a fixed 520 px board
  // (and a 520 + 280 px game view) overflowed it under the sidebar and the
  // chat on laptops (live site, 2026-09-29).
  const [boardArea, setBoardArea] = useState({ width: 0, height: 0 });
  const boardAreaObserver = useRef<ResizeObserver | null>(null);
  const measureBoardArea = useCallback((el: HTMLDivElement | null) => {
    boardAreaObserver.current?.disconnect();
    boardAreaObserver.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (el.clientWidth > 0) setBoardArea({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    boardAreaObserver.current = new ResizeObserver(measure);
    boardAreaObserver.current.observe(el);
  }, []);
  // Height the mode's strip takes under the board (moves, play rows, step panel).
  // «Моменты» sit in the chat column's footer, not under the board.
  // The game strip's height besides the board, measured (it grows with the viewing strip, the notation, the result).
  const [playChrome, setPlayChrome] = useState(0);
  const playStripObserver = useRef<ResizeObserver | null>(null);
  const boardSizeRef = useRef(520);
  const measurePlayStrip = useCallback((el: HTMLDivElement | null) => {
    playStripObserver.current?.disconnect();
    playStripObserver.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const chrome = Math.max(0, el.offsetHeight - boardSizeRef.current);
      setPlayChrome((prev) => (Math.abs(prev - chrome) > 4 ? chrome : prev));
    };
    measure();
    playStripObserver.current = new ResizeObserver(measure);
    playStripObserver.current.observe(el);
  }, []);
  const below = mode === 'viewer' ? 52 : mode === 'play' ? (playChrome || 220) + 8 : mode === 'puzzle' ? 170 : 0;

  // Desktop: the mode's strip renders under the board too.
  const responsiveBoardSize = useMemo(() => {
    if (!boardArea.width) return 520;
    const byHeight = boardArea.height ? boardArea.height - (mode === 'play' ? 0 : 44) - below : 520;
    return snapTo8(Math.max(280, Math.min(520, boardArea.width - 8, byHeight)));
  }, [boardArea.width, boardArea.height, below, mode]);
  boardSizeRef.current = responsiveBoardSize;

  // An opened master game: the move list sits beside the board when the board
  // keeps at least MIN_BESIDE px that way, else under it — with the board sized
  // so board, controls and list fit the height.
  const gameLayout = useMemo(() => {
    const PANEL = 220;
    const GAP = 8;
    const CONTROLS = 56;
    const LIST = 150;
    const MIN_BESIDE = 440;
    if (!boardArea.width) return { beside: true, size: responsiveBoardSize, panelWidth: PANEL };
    const besideSize = Math.min(520, boardArea.width - PANEL - GAP, boardArea.height - CONTROLS - GAP);
    if (besideSize >= MIN_BESIDE) {
      return { beside: true, size: snapTo8(besideSize), panelWidth: PANEL };
    }
    const underSize = Math.min(520, boardArea.width - GAP, boardArea.height - CONTROLS - LIST - 2 * GAP);
    const size = snapTo8(Math.max(280, underSize));
    return { beside: false, size, panelWidth: size };
  }, [boardArea.width, boardArea.height, responsiveBoardSize]);

  // Redirect unauthenticated users to sign-in
  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      router.push('/sign-in');
    }
  }, [isLoaded, isSignedIn, router]);

  // Handle board actions from chat. Actions addressed to a master-game tab
  // (board_id) navigate it or draw on it; everything else goes to the study
  // board, which the server keeps in step (see Session.apply_board_actions).
  // The position last saved to the server's study board (the sync effect below) — or one the server already holds.
  const lastSyncedFenRef = useRef<string | null>(null);
  const handleBoardActions = useCallback(
    (incoming: BoardAction[]): 'boardKeptGame' | void => {
      // The board shows another position of the game against the coach (game_view, 26.10): browsed, not played.
      for (const a of incoming) {
        if (a.type !== 'game_view') continue;
        if (viewingVariationRef.current) backToMainLineRef.current();  // a side line on the board: the main line first
        if (a.ply === null) board.lastMove();
        else board.goToMove(a.ply);
      }
      const actions = incoming.filter((a) => a.type !== 'game_view');
      const routed = routeBoardActions(actions, openedGames.map((g) => g.id));
      // A game the coach started or moved on (start_game / make_game_move, text or voice): shown
      // exactly as a game started with the button (2026-10-12).
      if (routed.game) applyGameViewRef.current?.(routed.game);
      for (const [id, tabActions] of Object.entries(routed.tabs)) {
        const last = (openedGames.find((g) => g.id === id)?.moves.length ?? 0) - 1;
        setGameMoveIndices((prev) => ({
          ...prev,
          [id]: applyTabActions({ index: prev[id] ?? -1, annotations: EMPTY_ANNOTATIONS }, tabActions, last).index,
        }));
        setTabAnnotations((prev) => ({
          ...prev,
          [id]: applyTabActions({ index: -1, annotations: prev[id] ?? EMPTY_ANNOTATIONS }, tabActions, last).annotations,
        }));
      }
      if (routed.focusTab) setActiveGameId(routed.focusTab);
      const forStudy = routed.study;
      if (forStudy.length) {
        // While a game is on, the study board IS the game: the coach may draw
        // on it but never change the position under the student.
        const live = gameRef.current?.status === 'playing';
        const allowed = live
          ? forStudy.filter((a) => a.type === 'draw_arrows' || a.type === 'highlight_squares' || a.type === 'flip_board')
          : forStudy;
        // A game or a position the student brought (no board_id) while the game is on stays off its board: said
        // over the board, where «Ход не принят» stands — in the chat alone a child took it for a failed upload, and
        // the chat even said «Загрузил партию» (tester 04.12). The chat is told so it does not claim the load.
        const kept: 'boardKeptGame' | undefined =
          live && forStudy.some((a) => !a.board_id && (a.type === 'set_fen' || a.type === 'load_pgn'))
            ? 'boardKeptGame'
            : undefined;
        if (kept) setGameError(t(kept));
        if (!allowed.length) return kept;
        board.applyBoardActions(allowed);
        // A position the server already holds is not saved back to it (lib/coach/route-board-actions.positionAfter).
        const held = positionAfter(allowed);
        if (held && lastSyncedFenRef.current !== null) lastSyncedFenRef.current = held;
        setActiveGameId(null);
        if (live) return kept;
        // Another game on the board, or a position the student put there themselves (a photo, a pasted FEN — no
        // board_id): a step-by-step review that was on is over, its board and panel would hide what was just loaded
        // («Распознал позицию с фото и поставил на доску» under the review's own position, tester 26.11).
        if (forStudy.some((a) => a.type === 'load_pgn' || (a.type === 'set_fen' && !a.board_id))) {
          dispatchMode({ type: 'moments_ended' });
        }
        // Actions the coach produced arrive stamped with board_id and are
        // already applied to the server board; a pasted PGN / FEN (no id)
        // must be persisted from here or a reload would lose the game.
        if (sessionId && studyBoardId) {
          for (const a of forStudy) {
            if (a.board_id) continue;
            if (a.type === 'load_pgn') void coachApi.updateBoard(sessionId, studyBoardId, { pgn: a.pgn });
            else if (a.type === 'set_fen') void coachApi.updateBoard(sessionId, studyBoardId, { fen: a.fen });
          }
        }
      }
    },
    [board, openedGames, sessionId, studyBoardId, setActiveGameId, t]
  );

  // The coach's actions may switch the active board server-side.
  const handleActiveBoardChanged = useCallback(
    (id: string) => {
      setActiveGameId(openedGames.some((g) => g.id === id) ? id : null);
    },
    [openedGames, setActiveGameId]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          board.prevMove();
          break;
        case 'ArrowRight':
          e.preventDefault();
          board.nextMove();
          break;
        case 'Home':
          e.preventDefault();
          board.firstMove();
          break;
        case 'End':
          e.preventDefault();
          board.lastMove();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          board.applyBoardAction({ type: 'flip_board' });
          break;
        case 'Escape':
          if (board.puzzleMode) {
            e.preventDefault();
            board.resetBoard();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [board]);

  // Load the signed-in user's session from localStorage. The restore waits for
  // the subscription check, so a paywalled visit never calls Hermes.
  const canUseCoach = !!userId && !subscription.loading && subscription.active;
  useEffect(() => {
    if (!canUseCoach || !userId) return;
    const saved = loadSessionId(userId);
    if (saved) setSessionId(saved);
  }, [canUseCoach, userId]);

  // Save session to localStorage
  const handleSessionCreated = useCallback(
    (id: string) => {
      setSessionId(id);
      if (userId) saveSessionId(userId, id);
    },
    [userId],
  );

  // Restore the session's boards from the server: the study board's position,
  // history and orientation, and every master-game tab. Runs once per session
  // id. Only Hermes's own "Session not found" forgets the id — a session that
  // is gone or belongs to another account. Any other failure keeps it: a
  // Hermes without the boards API (404) or a hiccup must not wipe the chat, as
  // it did right after the first answer on the live site (2026-09-25).
  useEffect(() => {
    if (!sessionId || restoredSessionRef.current === sessionId) return;
    restoredSessionRef.current = sessionId;
    let cancelled = false;
    void (async () => {
      const data = await coachApi.listBoards(sessionId);
      if (cancelled || !data) return;
      if (data === SESSION_NOT_FOUND) {
        restoredSessionRef.current = null;
        setSessionId((current) => (current === sessionId ? null : current));
        if (userId) clearSessionId(userId);
        return;
      }
      const study = data.boards.find((b) => b.kind === 'study' || b.kind === 'puzzle') ?? data.boards[0];
      const games: OpenedGame[] = [];
      const indices: Record<string, number> = {};
      const annotations: Record<string, ViewerAnnotations> = {};
      const labels = { you: t('youLabel'), coach: t('coachLabel') };
      for (const b of data.boards) {
        if (b.id === study?.id) continue;
        const g = openedGameFromBoard(b, labels);
        if (g) {
          games.push(g);
          indices[g.id] = b.ply - 1; // viewer index: -1 = start position
          annotations[g.id] = { arrows: b.annotations?.arrows ?? [], highlights: b.annotations?.highlights ?? [] };
        }
      }
      setOpenedGames(games);
      setGameMoveIndices(indices);
      setTabAnnotations(annotations);

      // A game in progress comes back onto the study board, student's colour up.
      const liveBoard = data.boards.find((b) => gameViewFromBoard(b) !== null);
      const liveGame = liveBoard ? gameViewFromBoard(liveBoard) : null;

      if (study && keepsLocalBoard(study, { fen: board.fen, pgn: board.pgn })) {
        // The session is new and empty (the voice start creates it), the board is what the student has set up:
        // it stays, and the session learns it (lib/coach/game-restore.keepsLocalBoard, 11.11).
        setStudyBoardId(study.id);
        void coachApi.updateBoard(sessionId, study.id, board.pgn ? { pgn: board.pgn, ply: board.moveIndex } : { fen: board.fen });
      } else if (study) {
        setStudyBoardId(study.id);
        board.resetBoard();
        if (study.puzzle?.solution && study.puzzle.fen) {
          // …with its place in the set, kept by the server's board («Задача 2 из 5» after a reload, 29.11)
          board.applyBoardAction({
            type: 'set_puzzle',
            fen: study.puzzle.fen,
            solution: study.puzzle.solution,
            ...(study.puzzle.place ? { place: study.puzzle.place } : {}),
          });
          // …and goes on where it was: the moves made are played again up to the position the session kept.
          board.restorePuzzleTo(study.fen);
        } else if (study.pgn) {
          board.applyBoardAction({ type: 'load_pgn', pgn: study.pgn });
          board.goToMove(study.ply);
        } else if (study.fen) {
          board.applyBoardAction({ type: 'set_fen', fen: study.fen });
        }
        // A puzzle faces the side the student plays (set_puzzle turns the board, tester 18.11); the board's stored
        // orientation is for everything else.
        if (!(study.puzzle?.solution && study.puzzle.fen)) board.setOrientation(study.orientation);
        if (study.annotations?.arrows?.length) {
          board.applyBoardAction({ type: 'draw_arrows', arrows: study.annotations.arrows });
        }
        if (study.annotations?.highlights?.length) {
          board.applyBoardAction({
            type: 'highlight_squares',
            squares: study.annotations.highlights,
            color: study.annotations.highlight_color ?? 'yellow',
          });
        }
      }
      if (liveGame) {
        setGame(liveGame);
        dispatchMode({ type: 'game_started' });
        board.resetBoard();
        if (liveGame.pgn) board.applyBoardAction({ type: 'load_pgn', pgn: liveGame.pgn });
        // no moves yet: the game's own position — a game from a set position began there, not at the start (04.12)
        else board.applyBoardAction({ type: 'set_fen', fen: liveGame.fen });
        board.setOrientation(liveGame.student_color);
        setActiveGameId(null);
      } else {
        setGame(null);
        dispatchMode({ type: 'game_closed' });
        setActiveGameId(
          data.active_board_id && games.some((g) => g.id === data.active_board_id) ? data.active_board_id : null,
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // board callbacks are stable (useCallback) — only the session id drives this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // A lesson's task solved here is solved in the lesson too — the coach server writes it (hermes/src/lesson_credit.py,
  // 30.11). The Learn pages keep their progress in the client cache (lib/cache), and this write is not one of their
  // own: they are told to refetch, once the board's save has reached the server.
  const solvedPuzzle = board.puzzleMode && board.puzzleState?.solved
    ? `${board.puzzleState.fen}|${board.puzzleState.epoch ?? 0}`
    : null;
  useEffect(() => {
    if (!solvedPuzzle) return;
    const timer = setTimeout(() => void invalidateAfter('lessonPuzzleCompleted'), 2500);
    return () => clearTimeout(timer);
  }, [solvedPuzzle]);

  // Keep the study board's position on the server (debounced) so a reload
  // shows what the student was looking at even without a chat turn.
  useEffect(() => {
    if (!sessionId || !studyBoardId) return;
    if (gameLive) return; // the game endpoint persists every move itself
    if (lastSyncedFenRef.current === null) {
      lastSyncedFenRef.current = board.fen; // first render after restore: nothing to sync
      return;
    }
    if (lastSyncedFenRef.current === board.fen) return;
    const fen = board.fen;
    const timer = setTimeout(() => {
      lastSyncedFenRef.current = fen;
      void coachApi.updateBoard(sessionId, studyBoardId, { position: fen });
    }, 700);
    return () => clearTimeout(timer);
  }, [board.fen, sessionId, studyBoardId, gameLive]);

  // ── Game against the coach ─────────────────────────────────────────────
  const applyGameView = useCallback(
    (view: GameStateView) => {
      const previous = gameRef.current;
      const newGame = !previous || previous.board_id !== view.board_id;
      const prevMoves = newGame ? 0 : previous.moves.length;
      setGame(view);
      setViewingVariation(null);
      setGameError(null);
      if (newGame) {
        // a new game by voice or words: the old game's remark and verdict go (audit 26.10)
        setCoachLine(null);
        setVerdictToast(null);
      } else if (movesWentBack(previous.moves, view.moves)) {
        // «Вернуть», a cut, a side line continued: the remark and the badge were about moves that are gone (25.11)
        setCoachLine(null);
        setVerdictToast(null);
      }
      dispatchMode({ type: 'game_started' });
      stopAnimation();
      board.setOrientation(view.student_color);
      if (view.pgn) {
        board.applyBoardAction({ type: 'load_pgn', pgn: view.pgn });
        const total = view.moves.length;
        // The student's move first, the engine's reply after it has been seen; on a new game as Black the start
        // first, then the engine's opening move (26.10): moves one after the other, not one jump.
        const firstStep = animationMsRef.current <= 0 ? null
          : !newGame && total - prevMoves === 2 && view.student && view.engine ? total - 1
          : newGame && total === 1 && view.engine ? 0
          : null;
        if (firstStep !== null) {
          const replay = gameStartBoard(view.start_fen);
          try {
            for (const san of view.moves.slice(0, firstStep)) replay.move(san);
            setShownFen(replay.fen());
            animTimerRef.current = setTimeout(() => {
              animTimerRef.current = null;
              setShownFen(null);
            }, animationMsRef.current + 150);
          } catch {
            setShownFen(null);
          }
        }
      } else board.applyBoardAction({ type: 'set_fen', fen: view.fen });
    },
    [board, stopAnimation],
  );
  applyGameViewRef.current = applyGameView;

  const requestGameComment = useCallback(
    (sid: string, view: GameStateView, turnId?: number) => {
      void chatRef.current?.streamAssistant(
        `/api/coach/sessions/${encodeURIComponent(sid)}/game/${encodeURIComponent(view.board_id)}/comment`,
        // speech: the moves were just said aloud — the comment does not restate them (audit 26.10)
        { event: view.status === 'finished' ? 'end' : 'move', speech: chatRef.current?.voiceSpeaks() || undefined },
        turnId,
      );
    },
    [],
  );

  // Why a game action failed, in the student's language; null while the page is leaving for the upgrade path.
  // Start / resign / takeback lost Hermes's reason («Не удалось начать партию: start») — seam audit 28.10.
  const gameFailureReason = useCallback(
    (err: unknown): string | null => {
      if (err instanceof CoachApiError) {
        if (err.message === 'MEMBERSHIP_RESTRICTED') return null;
        return coachErrorText(t, err.code, { retryAfter: err.retryAfter, detail: err.message });
      }
      return err instanceof Error && err.message === 'session' ? coachErrorText(t, 'server') : coachErrorText(t, 'unreachable');
    },
    [t],
  );

  const handleStartGame = useCallback(
    async (options: GameStartOptions) => {
      setGameThinking(true);
      try {
        let sid = sessionId;
        if (!sid) {
          const created = await coachApi.createSession();
          if (!created) throw new Error('session');
          sid = created.id;
          handleSessionCreated(sid);
        }
        const startSid = sid;
        const view = await startWithRetry(() => coachApi.startGame(startSid, options));
        setLastGameOptions(options);
        setGameDialogOpen(false);
        setCoachLine(null);
        setVerdictToast(null);
        setPlayChatOpen(false);
        board.resetBoard();
        applyGameView(view);
        // A warm-up was on: it waits for after the game, said now — not at the end of the game's review (28.11).
        if (view.warmup_paused) chatRef.current?.notice(t('warmupPausedForGame', view.warmup_paused));
        chatRef.current?.announceGame(view);  // the engine's first move when the student plays Black
      } catch (err: unknown) {
        const reason = gameFailureReason(err);
        if (reason !== null) setGameError(t('gameStartFailed', { reason }));
      } finally {
        setGameThinking(false);
      }
    },
    [sessionId, handleSessionCreated, board, applyGameView, t, gameFailureReason],
  );

  /** The board put back at the confirmed position (CoachBoard resetKey). */
  const [boardResetKey, setBoardResetKey] = useState(0);
  /** The server's game, asked again after a move that did not go through: shown when it moved on. */
  const resyncGame = useCallback(async (sid: string, boardId: string) => {
    const data = await coachApi.listBoards(sid).catch(() => null);
    if (!data || data === SESSION_NOT_FOUND) return;
    const record = data.boards.find((b) => b.id === boardId);
    const view = record ? gameViewFromBoard(record) : null;
    if (view && gameRef.current?.board_id === boardId && view.moves.length !== gameRef.current.moves.length) {
      applyGameView(view);
      setBoardResetKey((k) => k + 1);
    }
  }, [applyGameView]);

  const submitGameMove = useCallback(
    async (uci: string) => {
      const current = gameRef.current;
      if (!sessionId || !current || current.status !== 'playing') return;
      setGameThinking(true);
      try {
        const view = await coachApi.gameMove(sessionId, current.board_id, uci);
        applyGameView(view);
        setVerdictToast(moveVerdict(view.student));
        // The voice pipeline says the engine's reply (the student saw their own move) and then reads the coach's
        // comment into the same turn (26.10).
        const turnId = chatRef.current?.announceGame(view, true);
        if (view.comment_wanted || chatRef.current?.voicePipelineOn()) requestGameComment(sessionId, view, turnId);
      } catch (err: unknown) {
        const reason = gameFailureReason(err);
        if (reason !== null) setGameError(t('gameMoveFailed', { reason }));
        // The move did not go through (the connection dropped, tester 20.11): the piece goes back to the position the
        // server last confirmed, and the server's own game is asked for — the move may have reached it after all.
        setBoardResetKey((k) => k + 1);
        void resyncGame(sessionId, current.board_id);
      } finally {
        setGameThinking(false);
      }
    },
    [sessionId, applyGameView, requestGameComment, t, gameFailureReason, resyncGame],
  );

  // A move on the study board: the game's move while a game is on, otherwise
  // the free study move the hook already handles.
  const handleStudyMove = useCallback(
    (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
      const current = gameRef.current;
      if (current && current.status === 'playing') {
        if (!current.student_to_move || gameThinking) return;
        if (viewPlyRef.current !== null || viewingVariationRef.current) return;  // browsing: the game is not changed by a move there
        void submitGameMove(`${from}${to}${promotion ?? ''}`);
        return;
      }
      board.setFenFromMove(from as Parameters<typeof board.setFenFromMove>[0], to as Parameters<typeof board.setFenFromMove>[1], promotion);
    },
    [board, gameThinking, submitGameMove],
  );

  const handleGameTakeback = useCallback(async () => {
    if (!sessionId || !game) return;
    try {
      applyGameView(await coachApi.gameTakeback(sessionId, game.board_id));
    } catch (err: unknown) {
      // A refused takeback was silent: the board just did not change (seam audit 28.10).
      const reason = gameFailureReason(err);
      if (reason !== null) setGameError(t('gameTakebackFailed', { reason }));
    }
  }, [sessionId, game, applyGameView, t, gameFailureReason]);
  const backToMainLineRef = useRef<() => void>(() => {});

  // A side line on the board: the main line up to its ply, then its moves — the game itself untouched.
  const showVariation = useCallback((index: number, count: number) => {
    const current = gameRef.current;
    const v = current?.variations?.[index];
    if (!current || !v) return;
    // the whole side line is loaded, the board on the clicked move: ◀ ▶ walk the line (audit 26.10)
    const line = [...current.moves.slice(0, v.at_ply), ...v.moves];
    const pgn = line.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ');
    setViewingVariation({ index, count });
    viewingVariationRef.current = { index, count };
    board.applyBoardAction({ type: 'load_pgn', pgn: `${pgn} *` });
    board.goToMove(v.at_ply + count);
  }, [board]);

  const backToMainLine = useCallback(() => {
    const current = gameRef.current;
    setViewingVariation(null);
    viewingVariationRef.current = null;
    if (!current) return;
    if (current.pgn) board.applyBoardAction({ type: 'load_pgn', pgn: current.pgn });
    else board.applyBoardAction({ type: 'set_fen', fen: current.fen });
  }, [board]);
  backToMainLineRef.current = backToMainLine;

  const handleGameContinue = useCallback(async () => {
    const current = gameRef.current;
    const ply = viewPlyRef.current;
    // A side line on the board: the game goes on from the position shown on it (item 4, 26.10).
    const line = viewingVariationRef.current ? viewLineRef.current : null;
    if (!sessionId || !current || (ply === null && !line)) return;
    setGameThinking(true);
    try {
      const view = await coachApi.gameContinue(sessionId, current.board_id, ply ?? 0, line ?? undefined);
      applyGameView(view);
      chatRef.current?.announceGame(view, true);  // the engine's move from the new point, if it moved
    } catch (err: unknown) {
      const reason = gameFailureReason(err);
      if (reason !== null) setGameError(t('gameMoveFailed', { reason }));
    } finally {
      setGameThinking(false);
    }
  }, [sessionId, applyGameView, t, gameFailureReason]);

  const handleGameResign = useCallback(async () => {
    if (!sessionId || !game) return;
    let view: GameStateView;
    try {
      view = await coachApi.gameResign(sessionId, game.board_id);
    } catch (err: unknown) {
      const reason = gameFailureReason(err);
      if (reason !== null) setGameError(t('gameResignFailed', { reason }));
      return;
    }
    applyGameView(view);
    requestGameComment(sessionId, view);
  }, [sessionId, game, applyGameView, requestGameComment, t, gameFailureReason]);

  const handleGameClose = useCallback(() => {
    stopAnimation();
    setViewingVariation(null);
    setGame(null);
    setGameError(null);
    setCoachLine(null);
    setVerdictToast(null);
    dispatchMode({ type: 'game_closed' });
    if (sessionId && studyBoardId) void coachApi.updateSession(sessionId, { active_board_id: studyBoardId });
  }, [sessionId, studyBoardId, stopAnimation]);

  // Switch to another saved session (from the sessions panel).
  const handleSelectSession = useCallback(
    (id: string) => {
      if (id === sessionId) return;
      stopAnimation();
      setViewingVariation(null);
      board.resetBoard();
      setOpenedGames([]);
      setGameMoveIndices({});
      setTabAnnotations({});
      dispatchMode({ type: 'reset' });
      setStudyBoardId(null);
      setGame(null);
      lastSyncedFenRef.current = null;
      handleSessionCreated(id);
    },
    [sessionId, board, handleSessionCreated, stopAnimation]
  );

  const handleNewSession = useCallback(() => {
    board.resetBoard();
    setGame(null);
    setOpenedGames([]);
    setGameMoveIndices({});
    setTabAnnotations({});
    dispatchMode({ type: 'reset' });
    setStudyBoardId(null);
    lastSyncedFenRef.current = null;
    restoredSessionRef.current = null;
    setSessionId(null);
    if (userId) clearSessionId(userId);
  }, [board, userId]);

  // «Новая сессия» during a game asks first: the game ends with it (tester 20.11 — it was gone without a word).
  const [confirmNewSession, setConfirmNewSession] = useState(false);
  const requestNewSession = useCallback(() => {
    if (gameRef.current?.status === 'playing') setConfirmNewSession(true);
    else handleNewSession();
  }, [handleNewSession]);

  // Active game derived from state
  const activeGame = useMemo(
    () => openedGames.find((g) => g.id === activeGameId) ?? null,
    [openedGames, activeGameId]
  );

  // The position the chat asks about: the open master game's current move, else the board.
  const chatFen = momentFen
    ? momentFen
    : activeGameId && activeGame
      ? (gameMoveIndices[activeGameId] ?? -1) === -1
        ? activeGame.startingFen
        : activeGame.fens[gameMoveIndices[activeGameId]]
      : board.fen;

  // Warm Hermes' analysis of that position while the student looks at it, so a
  // question about it starts from Stockfish's result. Not during a live game:
  // the coach hints there and gets no engine line.
  useEffect(() => {
    if (gameLive || !chatFen) return;
    const timer = setTimeout(() => coachApi.prewarmEngine(chatFen), 500);
    return () => clearTimeout(timer);
  }, [chatFen, gameLive]);

  // Open a game from chat results as a tab (persisted as a master_game board)
  const handleOpenGame = useCallback(async (game: GameResult) => {
    // If already open, just switch to that tab. A TWIC card is recognised by its
    // players and date; an own / imported card (it carries the PGN) by the PGN.
    const source = game.source ?? 'twic';
    const existing = source === 'twic'
      ? openedGames.find((g) => g.source === 'twic' && g.white === game.white_name && g.black === game.black_name && g.date === game.date)
      : openedGames.find((g) => g.source === source && g.pgn === game.pgn);
    if (existing) {
      setActiveGameId(existing.id);
      return;
    }

    // Max 10 tabs
    if (openedGames.length >= 10) return;

    try {
      let pgn = game.pgn;
      if (!pgn) {
        // Master database game: fetch the PGN by TWIC id.
        const token = await getToken();
        const res = await fetch(`/api/openings/games/${game.id}/pgn`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        pgn = data.pgn as string;
      }
      const { moves, fens, startingFen } = parseGamePgn(pgn);

      let boardId = `local-${game.id}`;
      if (sessionId) {
        const created = await coachApi.createBoard(sessionId, {
          kind: 'master_game',
          title: `${game.white_name} vs ${game.black_name}`,
          pgn,
          ply: 0,
          source: {
            kind: source,
            twic_game_id: source === 'twic' ? game.id : undefined,
            game_id: source === 'twic' ? undefined : game.id,
            white: game.white_name,
            black: game.black_name,
            white_elo: game.white_elo,
            black_elo: game.black_elo,
            result: game.result,
            eco: game.eco,
            date: game.date,
            event: game.event,
          },
          activate: true,
        });
        if (created) boardId = created.id;
      }
      const gameIdStr = boardId;

      const opened: OpenedGame = {
        id: gameIdStr,
        white: game.white_name,
        black: game.black_name,
        whiteElo: game.white_elo ?? undefined,
        blackElo: game.black_elo ?? undefined,
        result: game.result,
        eco: game.eco,
        date: game.date,
        event: game.event,
        pgn,
        moves,
        fens,
        startingFen,
        source,
      };

      setOpenedGames((prev) => [...prev, opened]);
      setActiveGameId(gameIdStr);
    } catch (err) {
      console.error('Failed to load game PGN:', err);
    }
  }, [openedGames, getToken, sessionId, setActiveGameId]);

  // Close a game tab
  const handleCloseGame = useCallback((gameId: string) => {
    setOpenedGames((prev) => prev.filter((g) => g.id !== gameId));
    setGameMoveIndices((prev) => {
      const next = { ...prev };
      delete next[gameId];
      return next;
    });
    dispatchMode({ type: 'tab_closed', id: gameId });
    if (sessionId && !gameId.startsWith('local-')) void coachApi.deleteBoard(sessionId, gameId);
  }, [sessionId]);

  // Tell the server which tab is active; the coach's next turn targets it.
  const selectTab = useCallback(
    (gameId: string | null) => {
      setActiveGameId(gameId);
      const boardId = gameId ?? studyBoardId;
      if (sessionId && boardId && !boardId.startsWith('local-')) {
        void coachApi.updateSession(sessionId, { active_board_id: boardId });
      }
    },
    [sessionId, studyBoardId, setActiveGameId]
  );

  // Persist a game tab's ply (debounced) so reopening lands on the same move.
  useEffect(() => {
    if (!sessionId || !activeGameId || activeGameId.startsWith('local-')) return;
    const idx = gameMoveIndices[activeGameId];
    if (idx === undefined) return;
    const timer = setTimeout(() => {
      void coachApi.updateBoard(sessionId, activeGameId, { ply: idx + 1 });
    }, 700);
    return () => clearTimeout(timer);
  }, [gameMoveIndices, activeGameId, sessionId]);

  // The coach's turns target the game board while a game is on (so it knows
  // the game), the tab being viewed, or the study board.
  const activeBoardId = activeGameId ?? (gameLive && game ? game.board_id : null) ?? studyBoardId;

  // A puzzle the coach sets is solved step by step (PuzzleFlow); the mode follows the board hook.
  useEffect(() => {
    dispatchMode({ type: board.puzzleMode ? 'puzzle_started' : 'puzzle_ended' });
  }, [board.puzzleMode]);
  const puzzle = usePuzzleStep(board.puzzleState, board.fen, board.validatePuzzleMove, board.playPuzzleReply);

  const startMoments = useCallback((summary: ReviewMomentsSummary) => {
    // A live game owns the board (coach-mode «moments_started»): say so instead of a button that does nothing
    // (tester 20.11, «Начать» on the card of the game just reviewed, during the rematch).
    if (mode === 'play') {
      if (game?.status === 'playing') {
        chatRef.current?.notice(t('momentsAfterGame'));
        return;
      }
      // A finished game only waits for its card to be closed: «Начать» is the student's word that it is done with,
      // so it closes as «Закрыть» would and the review opens at once (tester 28.11: after resigning, «Разобрать» →
      // «Начать» answered «доиграй её или закрой»).
      handleGameClose();
    }
    setReview(summary);
    dispatchMode({ type: 'moments_started' });
  }, [mode, game?.status, handleGameClose, t]);
  const exitMoments = useCallback(() => dispatchMode({ type: 'moments_ended' }), []);
  // Phones: a verdict opens the sheet to half so the feedback panel fits; the next moment drops it to peek.
  const momentPhase = momentsOn ? moments.state.step.phase : null;
  useEffect(() => {
    if (isDesktop || !momentPhase) return;
    if (momentPhase === 'correct' || momentPhase === 'wrong') dispatchSheet({ type: 'snap', detent: 'half' });
    else if (momentPhase === 'idle') dispatchSheet({ type: 'snap', detent: 'peek' });
  }, [momentPhase, isDesktop]);
  // The review ended, or a puzzle / game took the board: drop it.
  useEffect(() => {
    if (modeState.base !== 'moments') setReview(null);
  }, [modeState.base]);

  // The student stepping through a game tab: the coach's arrows were for another position.
  const jumpTab = useCallback((id: string, index: (prev: number) => number) => {
    setGameMoveIndices((prev) => ({ ...prev, [id]: index(prev[id] ?? -1) }));
    setTabAnnotations((prev) => (prev[id] ? { ...prev, [id]: EMPTY_ANNOTATIONS } : prev));
  }, []);

  const verdict = game?.status === 'playing' ? moveVerdict(game.student) : null;
  const clearVerdictToast = useCallback(() => setVerdictToast(null), []);
  const closeGameDialog = useCallback(() => {
    setGameDialogOpen(false);
    setGameError(null);
  }, []);
  /** Bumped by every finished answer: the session's name may have changed with it (see the title below). */
  const [answers, countAnswer] = useReducer((n: number) => n + 1, 0);
  const handleAssistantReply = useCallback((text: string) => {
    if (gameRef.current) setCoachLine(coachRemark(text) || null);
    countAnswer();
  }, []);

  // The study board's moves for the mobile move strip (the hook keeps positions).
  const studyMoves = useMemo(() => sanMoves(board.fens), [board.fens]);

  // The mobile context bar's title: the session's name, or its first question.
  // Re-read when the sessions sheet closes (it may have been renamed there), after every answer and when a game
  // begins or ends: the server names the session by what is in it now — the first question once there is one, the
  // latest game against the coach. Read once, the bar kept «Позиция: король и пешка — король» of the pasted
  // position through three games (tester 09.12).
  const [sessionTitle, setSessionTitle] = useState<string | null>(null);
  /** A game is named by its moves: it has a name of its own from the first one. */
  const gameBegun = (game?.moves?.length ?? 0) > 0;
  useEffect(() => {
    if (isDesktop || sessionsOpen) return;
    if (!sessionId) {
      setSessionTitle(null);
      return;
    }
    let cancelled = false;
    void coachApi.listSessions().then((list) => {
      const current = list?.find((x) => x.id === sessionId);
      if (!cancelled) setSessionTitle(current ? current.title || current.preview || null : null);
    });
    return () => {
      cancelled = true;
    };
  }, [isDesktop, sessionId, sessionsOpen, answers, game?.board_id, game?.status, gameBegun]);

  if (!isLoaded || subscription.loading) {
    return <LoadingScreen isVisible={true} />;
  }

  if (!isSignedIn) {
    return null; // Will redirect via useEffect
  }

  if (!subscription.active) {
    return (
      <UpgradePrompt feature={t('feature')}>
        <CoachPaywallPreview />
      </UpgradePrompt>
    );
  }

  const viewerAnnotations = (activeGameId && tabAnnotations[activeGameId]) || EMPTY_ANNOTATIONS;
  const onPuzzle = modeState.base === 'puzzle' && board.puzzleState !== null;
  // The move just shown on the game's board, highlighted (the engine's reply after a move, the student's move during
  // the first animation step, the move of a browsed ply) — audit 26.10: no highlight at all on voice moves.
  const gameLastMove = ((): [Key, Key] | null => {
    if (!game) return null;
    const line = variationLine ?? game.moves;
    const ply = shownFen !== null ? board.fens.indexOf(shownFen) : board.moveIndex;
    if (ply <= 0 || ply > line.length) return null;
    try {
      const replay = gameStartBoard(game.start_fen);
      let last = null as null | { from: string; to: string };
      for (const san of line.slice(0, ply)) last = replay.move(san);
      return last ? [last.from as Key, last.to as Key] : null;
    } catch {
      return null;
    }
  })();

  const momentBoard = momentsOn ? moments.board : null;
  // The review's moment in the game's own notation: the move before it is the one lit. The strip kept the study
  // board's own place — the game's last move, 42...Qxa3#, over the board of move 31 (tester 26.11). -2: none lit
  // (the review of another game than the one in the strip).
  const reviewMoment = momentsOn ? currentMoment(moments.state) : null;
  const momentIndex = reviewMoment
    ? (studyMoves[reviewMoment.ply - 1] === reviewMoment.played ? reviewMoment.ply - 2 : -2)
    : null;
  const studyBoard = (
    <CoachBoard
      resetKey={boardResetKey}
      fen={momentBoard ? momentBoard.fen : onPuzzle ? puzzle.boardFen : (shownFen ?? board.fen)}
      lastMove={momentBoard || onPuzzle ? null : gameLastMove}
      controls={!(isDesktop && game)}
      arrows={momentBoard ? (momentBoard.arrows as Array<{ from: Key; to: Key; brush: string }>) : board.arrows}
      highlights={momentBoard ? (momentBoard.highlights as Key[]) : board.highlights}
      orientation={momentBoard ? momentBoard.orientation : board.orientation}
      movable={momentBoard ? momentBoard.movable : !onPuzzle || !puzzle.boardLocked}
      flash={momentsOn ? moments.flash : onPuzzle ? puzzle.flash : null}
      overlay={
        game && (
          <>
            {verdict && <VerdictBadge verdict={verdict} orientation={board.orientation} />}
            {verdictToast && <VerdictToast verdict={verdictToast} onDone={clearVerdictToast} />}
          </>
        )
      }
      animationDuration={animationMs}
      onMove={momentsOn ? moments.move : onPuzzle ? puzzle.move : handleStudyMove}
      onReset={gameLive ? () => {} : board.resetBoard}
      onFirst={board.firstMove}
      onPrev={board.prevMove}
      onNext={board.nextMove}
      onLast={board.lastMove}
      onFlip={() => board.applyBoardAction({ type: 'flip_board' })}
      // Phones: fluid — the shell's CSS sizes the board's box.
      boardSize={isDesktop ? responsiveBoardSize : undefined}
    />
  );

  const viewerTabs = openedGames.map((g) => ({
    id: g.id,
    title: `${g.white} vs ${g.black}`,
    subtitle: [g.result, g.event, g.date].filter(Boolean).join(' · '),
  }));

  // The game's notation with its side lines (26.10): under the board on phones (the stage), under the move
  // buttons on desktop (PlayStrip).
  const gameNotation = game ? (
    <GameNotation
      moves={game.moves}
      plyBase={gamePlyBase(game.start_fen)}
      variations={game.variations}
      currentIndex={viewingVariation && variationCount > 0 ? null : board.moveIndex - 1}
      currentVariation={viewingVariation && variationCount > 0 ? { index: viewingVariation.index, count: variationCount } : null}
      onJump={(i) => { if (viewingVariationRef.current) backToMainLine(); board.goToMove(i + 1); }}
      onJumpVariation={showVariation}
    />
  ) : null;

  const playActions = game && {
    game,
    thinking: gameThinking,
    chatOpen: playChatOpen,
    onHint: () => chatRef.current?.send(t('hintMessage')),
    onTakeback: () => void handleGameTakeback(),
    onResign: () => void handleGameResign(),
    onToggleChat: () => setPlayChatOpen((open) => !open),
    onReview: () => chatRef.current?.send(t('reviewMessage')),
    onRematch: () => void handleStartGame(rematchOptions(game, lastGameOptions)),
    onClose: handleGameClose,
    animationMs,
    onAnimationChange: (ms: number) => {
      setAnimationMs(ms);
      try { window.localStorage.setItem(ANIMATION_KEY, String(ms)); } catch { /* storage may be blocked */ }
    },
    // An earlier position on the board: the line under it (it used to cover the first rank, 26.10).
    viewing: viewingVariation && variationLine ? {
      label: variationCount > 0
        ? t('viewingLine', { line: variationLine.slice(variationAt, variationAt + variationCount).map((san, k) => moveLabel(gamePlyBase(game.start_fen) + variationAt + k + 1, san, k === 0)).join(' ') })
        : board.moveIndex <= 0 ? t('viewingStart') : t('viewingPast', { move: moveLabel(gamePlyBase(game.start_fen) + board.moveIndex, variationLine[board.moveIndex - 1] ?? '') }),
      busy: gameThinking,
      onContinue: () => void handleGameContinue(),
      onBack: backToMainLine,
    } : viewPly === null ? undefined : {
      label: viewPly === 0 ? t('viewingStart') : t('viewingPast', { move: moveLabel(gamePlyBase(game.start_fen) + viewPly, game.moves[viewPly - 1] ?? '') }),
      busy: gameThinking,
      onContinue: () => void handleGameContinue(),
      onBack: board.lastMove,
    },
    // Browsing the game's record (item 8): the board's own history, loaded from the game's PGN.
    nav: {
      index: Math.max(0, board.moveIndex),
      total: Math.max(0, board.fens.length - 1),
      label: board.moveIndex > 0 ? moveLabel(gamePlyBase(game.start_fen) + board.moveIndex, (variationLine ?? game.moves)[board.moveIndex - 1] ?? '') : '—',
      onFirst: board.firstMove,
      onPrev: board.prevMove,
      onNext: board.nextMove,
      onLast: board.lastMove,
    },
  };

  const puzzleFlow = onPuzzle && board.puzzleState && (
    <PuzzleFlow
      controls={puzzle}
      puzzle={board.puzzleState}
      onAsk={(message) => {
        // The answer to a hint or «Почему этот ход?» is seen: a phone's sheet at peek opens to half (tester 20.11).
        if (!isDesktop && sheetDetent === 'peek') dispatchSheet({ type: 'snap', detent: 'half' });
        chatRef.current?.send(message);
      }}
      onNextPuzzle={() => chatRef.current?.send(t('promptPuzzle'))}
      // ✕ leaves the puzzle on the page AND on the server (the position saved as the student's own): it was the
      // page's alone, so the server went on thinking the puzzle was being solved (tester 28.11).
      onExit={() => handleBoardActions([{ type: 'set_fen', fen: board.fen }])}
    />
  );

  const momentsFlow = momentsOn && (
    <MomentsFlow controls={moments} onAsk={(message) => chatRef.current?.send(message)} onExit={exitMoments} />
  );

  const gameErrorLine = gameError && !gameDialogOpen && (
    <div className="text-xs text-(--coach-danger)" role="alert" data-testid="game-error">
      {gameError}
    </div>
  );

  const playSetup = gameDialogOpen && (
    <PlaySetupSheet
      busy={gameThinking}
      initial={lastGameOptions}
      error={gameError}
      onStart={(options) => void handleStartGame(options)}
      onCancel={closeGameDialog}
    />
  );

  const coachChat = (
    <CoachChat
      ref={chatRef}
      currentFen={chatFen}
      currentPgn={board.pgn}
      studyPgn={!activeGameId && !gameLive && !board.puzzleMode ? board.pgn : null}
      screen={screenEcho(mode, board.puzzleMode ? board.puzzleState : null)}
      sessionId={sessionId}
      boardId={activeBoardId && !activeBoardId.startsWith('local-') ? activeBoardId : null}
      restoreHistory
      onBoardActions={handleBoardActions}
      onSessionCreated={handleSessionCreated}
      onActiveBoardChanged={handleActiveBoardChanged}
      onOpenGame={handleOpenGame}
      game={game}
      viewPly={viewPly}
      viewLine={viewLine}
      boardIsGame={!momentFen && !(activeGameId && activeGame)}
      composerHidden={gameLive && !playChatOpen}
      onAssistantReply={handleAssistantReply}
      // Phones: the sheet hosts the chat — its peek, the game's actions or the puzzle's steps.
      view={!isDesktop && sheetDetent === 'peek' ? 'peek' : 'thread'}
      onExpand={() => dispatchSheet({ type: 'expand' })}
      onComposerFocus={isDesktop ? undefined : () => dispatchSheet({ type: 'composer_focus' })}
      footerHugs={!isDesktop && !!playActions}
      footer={isDesktop ? momentsFlow || undefined : playActions ? <PlayActionBar {...playActions} viewing={undefined} /> : momentsFlow || puzzleFlow || undefined}
      mode={mode}
      // Phones: a card put something on the board — drop the sheet so it shows.
      onShowBoard={isDesktop ? undefined : () => dispatchSheet({ type: 'snap', detent: 'peek' })}
      onStartMoments={startMoments}
      // The empty session's home: today's plan (its «play the coach» opens the play setup).
      dailyPlan={{ greetingName: user?.firstName }}
      onPlayCoach={gameLive ? undefined : () => setGameDialogOpen(true)}
    />
  );

  if (!isDesktop) {
    const viewing = activeGameId ? activeGame : null;
    const modeLabel = {
      explore: t('modeExplore'),
      play: t('gameDialogTitle'),
      puzzle: t('puzzleTitle'),
      moments: t('momentsTitle'),
      viewer: t('modeViewer'),
    }[mode];
    const subtitle =
      openedGames.length > 0 ? `${modeLabel} · ${t('boardsCount', { count: openedGames.length + 1 })}` : modeLabel;

    let stageBoard: React.ReactNode = studyBoard;
    let above: React.ReactNode = null;
    let belowBoard: React.ReactNode = (
      <MoveStrip
        moves={studyMoves}
        currentIndex={momentIndex ?? board.moveIndex - 1}
        // In a review the board is the moment's: the strip shows where it is and does not walk the game under it.
        locked={momentIndex !== null}
        onJump={(i) => board.goToMove(i + 1)}
        onPrev={board.prevMove}
        onNext={board.nextMove}
      />
    );
    let stageChrome = MOVE_STRIP_PX;
    let peekPx: number | undefined;
    if (viewing && activeGameId) {
      const index = gameMoveIndices[activeGameId] ?? -1;
      stageBoard = (
        <CoachBoard
          fen={index === -1 ? viewing.startingFen : viewing.fens[index]}
          arrows={viewerAnnotations.arrows as Array<{ from: Key; to: Key; brush: string }>}
          highlights={viewerAnnotations.highlights as Key[]}
          orientation={board.orientation}
          onMove={() => {}}
          onReset={() => jumpTab(activeGameId, () => -1)}
          onFirst={() => jumpTab(activeGameId, () => -1)}
          onPrev={() => jumpTab(activeGameId, (i) => Math.max(-1, i - 1))}
          onNext={() => jumpTab(activeGameId, (i) => Math.min(viewing.moves.length - 1, i + 1))}
          onLast={() => jumpTab(activeGameId, () => viewing.moves.length - 1)}
          onFlip={() => board.applyBoardAction({ type: 'flip_board' })}
        />
      );
      belowBoard = (
        <MoveStrip
          moves={viewing.moves}
          currentIndex={index}
          onJump={(i) => jumpTab(activeGameId, () => i)}
          onPrev={() => jumpTab(activeGameId, (i) => Math.max(-1, i - 1))}
          onNext={() => jumpTab(activeGameId, (i) => Math.min(viewing.moves.length - 1, i + 1))}
        />
      );
    } else if (game) {
      // The sheet hugs the action bar (+ the composer while «Чат» is on) — measured
      // by the shell, these are the fallback; the board takes the full width and
      // the coach row the rest (see playStageCss).
      peekPx = PLAY_PEEK_PX + (playChatOpen ? PLAY_COMPOSER_PX : 0);
      above = (
        <div className="flex h-full flex-col px-2 pt-1 pb-2">
          <div className="min-h-0 flex-1">
            <PlayCoachRow
              game={game}
              thinking={gameThinking}
              comment={coachLine}
              onExpand={() => dispatchSheet({ type: 'snap', detent: 'half' })}
            />
          </div>
          {gameErrorLine}
        </div>
      );
      belowBoard = (
        <>
          {/* Tall phones: the notation fills the slack; elsewhere its box is 0 tall. */}
          <div className="shrink-0 overflow-hidden" style={{ height: playStageCss(peekPx).moveStrip }}>
            {gameNotation}
          </div>
          <div className="flex shrink-0 flex-col justify-center overflow-hidden px-2" style={{ height: PLAY_STUDENT_ROW_PX }}>
            {/* Browsing: the strip takes the student row's place, so the sheet's measured height never changes (audit 26.10). */}
            {playActions?.viewing ? <ViewingStrip {...playActions.viewing} compact /> : <PlayStudentRow game={game} thinking={gameThinking} />}
          </div>
        </>
      );
      stageChrome = PLAY_COACH_MIN_PX + PLAY_STUDENT_ROW_PX;
    }

    return (
      <div data-testid="coach-page" data-mode={mode}>
        <CoachShell
          bar={
            <ContextBar
              title={sessionTitle || t('title')}
              subtitle={subtitle}
              sessionsOpen={sessionsOpen}
              onOpenSessions={() => setSessionsOpen(true)}
              trailing={
                openedGames.length > 0 && (
                  <ViewerTabsSheet
                    compact
                    tabs={viewerTabs}
                    activeId={activeGameId}
                    onSelect={selectTab}
                    onClose={handleCloseGame}
                    open={tabsOpen}
                    onOpenChange={setTabsOpen}
                  />
                )
              }
              menu={{
                onPlay: gameLive ? null : () => setGameDialogOpen(true),
                onImport: () => chatRef.current?.openAttach(),
                onFlip: () => board.applyBoardAction({ type: 'flip_board' }),
                onBoardTabs: openedGames.length > 0 ? () => setTabsOpen(true) : null,
                onNewSession: requestNewSession,
              }}
            />
          }
          above={above}
          board={stageBoard}
          below={belowBoard}
          stageChrome={stageChrome}
          peekPx={peekPx}
          detent={sheetDetent}
          onSheet={dispatchSheet}
          sheet={coachChat}
          keyboard={keyboard}
        />
        {sessionsOpen && (
          <CoachSessions
            variant="sheet"
            currentSessionId={sessionId}
            onSelect={handleSelectSession}
            onNew={requestNewSession}
            onClose={() => setSessionsOpen(false)}
          />
        )}
        {playSetup}
      </div>
    );
  }

  return (
    <div className="h-screen supports-[height:100dvh]:h-[100dvh] flex flex-col" data-testid="coach-page" data-mode={mode}>
      <CoachDialog
        open={confirmNewSession}
        title={t('newSessionDuringGame')}
        message={t('newSessionDuringGameText')}
        confirmLabel={t('newSession')}
        danger
        onConfirm={() => {
          setConfirmNewSession(false);
          handleNewSession();
        }}
        onCancel={() => setConfirmNewSession(false)}
      />
      {/* Header */}
      <header className="flex items-center justify-between gap-2 px-2 sm:px-4 py-1.5 sm:py-2 border-b border-white/10">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            href="/dashboard"
            className="text-gray-400 hover:text-white transition-colors"
            title={t('backToDashboard')}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M17 10a.75.75 0 01-.75.75H5.612l4.158 3.96a.75.75 0 11-1.04 1.08l-5.5-5.25a.75.75 0 010-1.08l5.5-5.25a.75.75 0 111.04 1.08L5.612 9.25H16.25A.75.75 0 0117 10z"
              />
            </svg>
          </Link>
          <h1 className="text-base sm:text-lg font-semibold text-white whitespace-nowrap">{t('title')}</h1>
          {board.puzzleMode && (
            <span className="text-xs px-2 py-0.5 bg-yellow-500/20 text-yellow-400 rounded">
              {t('puzzleMode')}
            </span>
          )}
        </div>
        <div className="relative flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={() => setGameDialogOpen(true)}
            disabled={gameLive}
            className="text-xs sm:text-sm whitespace-nowrap text-gray-400 hover:text-white transition-colors disabled:opacity-40"
            data-testid="play-coach"
          >
            {t('playWithCoach')}
          </button>
          <button
            onClick={() => setSessionsOpen((v) => !v)}
            className="text-xs sm:text-sm whitespace-nowrap text-gray-400 hover:text-white transition-colors"
            aria-expanded={sessionsOpen}
          >
            {t('sessions')}
          </button>
          <button
            onClick={requestNewSession}
            className="text-xs sm:text-sm whitespace-nowrap text-gray-400 hover:text-white transition-colors"
          >
            {t('newSession')}
          </button>
          {sessionsOpen && (
            <CoachSessions
              currentSessionId={sessionId}
              onSelect={handleSelectSession}
              onNew={requestNewSession}
              onClose={() => setSessionsOpen(false)}
            />
          )}
        </div>
      </header>

      {playSetup}

      {/* Main content: Board + Chat split */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Board panel */}
        <div className="lg:w-[55%] flex flex-col p-2 sm:p-4 relative">
          {openedGames.length > 0 && (
            // Opened games: one stack chip; the sheet lists, switches and closes them.
            <div className="flex justify-center pb-2">
              <ViewerTabsSheet tabs={viewerTabs} activeId={activeGameId} onSelect={selectTab} onClose={handleCloseGame} />
            </div>
          )}
          <div ref={measureBoardArea} className="flex-1 min-h-0 flex items-center justify-center">
            {activeGameId && activeGame ? (
              <div className={`flex gap-2 ${gameLayout.beside ? 'flex-row items-start' : 'flex-col items-center'}`}>
                <CoachBoard
                  fen={
                    (gameMoveIndices[activeGameId] ?? -1) === -1
                      ? activeGame.startingFen
                      : activeGame.fens[gameMoveIndices[activeGameId]]
                  }
                  arrows={viewerAnnotations.arrows as Array<{ from: Key; to: Key; brush: string }>}
                  highlights={viewerAnnotations.highlights as Key[]}
                  orientation={board.orientation}
                  onMove={() => {}}
                  onReset={() => jumpTab(activeGameId, () => -1)}
                  onFirst={() => jumpTab(activeGameId, () => -1)}
                  onPrev={() => jumpTab(activeGameId, (i) => Math.max(-1, i - 1))}
                  onNext={() => jumpTab(activeGameId, (i) => Math.min(activeGame.moves.length - 1, i + 1))}
                  onLast={() => jumpTab(activeGameId, () => activeGame.moves.length - 1)}
                  onFlip={() => board.applyBoardAction({ type: 'flip_board' })}
                  boardSize={gameLayout.size}
                />
                <div style={{ width: gameLayout.panelWidth }} data-testid="game-viewer-side">
                  <ViewerMoveList
                    moves={activeGame.moves}
                    currentIndex={gameMoveIndices[activeGameId] ?? -1}
                    onJump={(index) => jumpTab(activeGameId, () => index)}
                    layout={gameLayout.beside ? 'list' : 'strip'}
                    maxHeight={gameLayout.size + 38}
                  />
                </div>
              </div>
            ) : game ? (
              <div className="flex flex-col items-center gap-1">
                {/* Desktop: the coach's words are in the chat beside the board (and spoken in voice mode) — no bubble
                    over the board; the strip's real height is measured so board + strip always fit (Asan, 27.10). */}
                <div ref={measurePlayStrip}>
                  <PlayStrip comment={null} width={responsiveBoardSize} {...playActions!} notation={gameNotation}>
                    {studyBoard}
                  </PlayStrip>
                </div>
                {gameErrorLine}
              </div>
            ) : puzzleFlow ? (
              <div className="flex flex-col items-center gap-2" style={{ width: responsiveBoardSize }}>
                {studyBoard}
                {puzzleFlow}
              </div>
            ) : (
              studyBoard
            )}
          </div>
        </div>

        {/* Chat panel */}
        <div className="flex-1 lg:flex-none lg:w-[45%] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col min-h-0">
          {coachChat}
        </div>
      </div>
    </div>
  );
}
