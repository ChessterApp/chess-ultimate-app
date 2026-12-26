'use client';

/**
 * usePuzzleRush — drives one Puzzle Rush run on top of the pure `runReducer`:
 * pack prefetch / top-up, the 3-2-1-Go! countdown, the §3 feedback/transition
 * timings, the local clock, sounds, and the single background `/runs/finish`
 * for signed-in players (with a localStorage outbox). No network call sits
 * between a move and its ✓/✕: the reducer judges the move in the same update.
 *
 * Paused runs: a run is saved on this device after every change, on a
 * heartbeat, and when the page goes away (unmount / pagehide), so leaving
 * mid-run shows "Run paused" on return (`paused`, `resume`, `endPaused`). The
 * clock stops while away. See `savedRun.ts` for ownership and the tab lease.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import type { Key } from 'chessground/types';
import { rushApi, type RushAuth } from '@/lib/puzzle-rush/api';
import { dequeueFinish, enqueueFinish, flushOutbox } from '@/lib/puzzle-rush/outbox';
import { newRunId, newSeed, retryDelay, topUpFrom } from '@/lib/puzzle-rush/pack';
import {
  finishRequest, initialRunState, resultTiles, reviewAttempts, runReducer, snapshotRun, snapshotTimedOut,
  type MoveOutcome, type RunAction, type RunUiState,
} from '@/lib/puzzle-rush/runReducer';
import {
  claimSavedRun, findSavedRun, HEARTBEAT_MS, removeSavedRun, runTakenOver, saveRun, triageSavedRuns,
  type SavedRun,
} from '@/lib/puzzle-rush/savedRun';
import { applyGuestScore, loadGuestBests, localStore, rawLocalStore, recordGuestScore, saveLastMode } from '@/lib/puzzle-rush/storage';
import type { ModeBests, RushMode, RushPuzzle } from '@/lib/puzzle-rush/types';
import { useSoundEffects } from '@/hooks/useSoundEffects';
import { track, ANALYTICS_EVENTS } from '@/lib/analytics/events';
import { requestStartTicket, type TicketRefusal } from '@/lib/game-tickets';

// §3 implementation targets.
export const TIMINGS = {
  COUNTDOWN_LEAD_IN: 750,
  COUNTDOWN_STEP: 750,
  GO_VISIBLE: 1100,
  BADGE_HOLD_OK: 160,
  BADGE_HOLD_FAIL: 240,
  BOARD_CLEAR: 150,
  FADE_IN: 170,
  REVEAL_IN_THREE: 200,
  COACH_VISIBLE: 2600,
} as const;

export type CountdownStep = 3 | 2 | 1 | 'go' | null;

const now = () => performance.now();

/** Same-tab signal that a run was saved by a hook instance that has since unmounted. */
const SAVED_EVENT = 'puzzleRush:saved';
const inRunPhase = (s: RunUiState) => s.phase === 'countdown' || s.phase === 'playing';
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

interface PendingPack {
  seed: string;
  promise: Promise<RushPuzzle[]>;
}

function fetchPack(): PendingPack {
  const seed = newSeed();
  const promise = rushApi.pack(seed).then((r) => r.puzzles);
  promise.catch(() => {}); // awaited (and handled) by start()
  return { seed, promise };
}

export function usePuzzleRush(initialMode: RushMode) {
  const { getToken, isSignedIn, userId, isLoaded } = useAuth();
  // Who saved runs belong to; unknown until Clerk has loaded.
  const owner = isLoaded ? userId ?? 'guest' : null;
  const { play } = useSoundEffects();
  const [state, dispatch] = useReducer(runReducer, initialMode, initialRunState);
  const [countdown, setCountdown] = useState<CountdownStep>(null);
  const [resultsClosed, setResultsClosed] = useState(false);
  // Guest bests as they were when the run started (the results derive from them).
  const [guestBefore, setGuestBefore] = useState<Record<RushMode, ModeBests> | null>(null);
  // Run id once it is recorded (server for signed-in, localStorage for guests).
  const [recordedRun, setRecordedRun] = useState<string | null>(null);
  const [finishFailed, setFinishFailed] = useState(false);
  // Why the last start was refused (daily limit / paused membership), if it was.
  const [refusal, setRefusal] = useState<TicketRefusal | null>(null);

  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Bumped per run so late timers / responses from an old run are ignored.
  const genRef = useRef(0);
  const finishedRef = useRef<string | null>(null);
  const nextPackRef = useRef<PendingPack | null>(null);
  const topUpRef = useRef(false);
  const outcomeRef = useRef<MoveOutcome | null>(null);
  // This tab's id for the saved-run lease, and the run it last saved (or claimed) and when.
  const [tab] = useState(newRunId);
  const knownRef = useRef<{ runId: string; rev: number } | null>(null);
  const lastRev = (runId: string) => (knownRef.current?.runId === runId ? knownRef.current.rev : null);
  const mountedRef = useRef(false);
  const ownerRef = useRef(owner);
  useLayoutEffect(() => {
    ownerRef.current = owner;
  });
  // The paused run offered on the mode select screen.
  const [paused, setPaused] = useState<SavedRun | null>(null);

  // Stable identity: Clerk's getToken may change per render.
  const clerkRef = useRef({ getToken, isSignedIn });
  useLayoutEffect(() => {
    clerkRef.current = { getToken, isSignedIn };
  });
  const auth = useCallback((): RushAuth => ({
    getToken: async () => (clerkRef.current.isSignedIn ? clerkRef.current.getToken() : null),
  }), []);

  const later = useCallback((ms: number, fn: () => void) => {
    const gen = genRef.current;
    timersRef.current.push(setTimeout(() => {
      if (gen === genRef.current) fn();
    }, ms));
  }, []);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Prefetch the first pack while the mode select is on screen.
  useEffect(() => {
    if (!nextPackRef.current) nextPackRef.current = fetchPack();
  }, []);

  // Resend runs whose /finish never landed (previous page loads).
  useEffect(() => {
    if (!isSignedIn || !userId) return;
    void flushOutbox(localStore(), userId, (body) => rushApi.finish(auth(), body));
  }, [isSignedIn, userId, auth]);

  /** Store the run for this owner; null when there is nothing to store or nowhere to store it. */
  const persist = useCallback((run: RunUiState, hold: boolean): 'saved' | 'lost' | 'failed' | null => {
    const store = rawLocalStore();
    const snapshot = snapshotRun(run, now());
    if (!store || !snapshot || !ownerRef.current) return null;
    const res = saveRun(store, ownerRef.current, tab, snapshot, { hold, lastRev: lastRev(snapshot.runId), now: Date.now() });
    if (typeof res === 'string') return res;
    knownRef.current = { runId: snapshot.runId, rev: res.rev };
    return 'saved';
  }, [tab]);

  /** Close a saved run where it was left and record it (expired / out of time / superseded). */
  const closeSaved = useCallback((entry: SavedRun) => {
    const store = rawLocalStore();
    if (!store) return;
    const ended = runReducer(initialRunState(entry.run.mode), {
      type: 'RUN_CLOSED', snapshot: entry.run, now: 0, wallNow: entry.savedAt,
    });
    const body = finishRequest(ended);
    if (entry.owner === 'guest') recordGuestScore(ended.mode, ended.score);
    else if (body) enqueueFinish(localStore(), entry.owner, body);
    removeSavedRun(store, entry.run.runId);
  }, []);

  /** Re-read this owner's saved runs: close the stale ones, offer the newest (not the one on screen). */
  const refreshPaused = useCallback((playingHere = true) => {
    const store = rawLocalStore();
    const who = ownerRef.current;
    if (!store || !who) {
      setPaused(null);
      return;
    }
    const current = playingHere && inRunPhase(stateRef.current) ? stateRef.current.runId : null;
    const { resumable, close } = triageSavedRuns(store, who, tab, Date.now(), snapshotTimedOut);
    const closing = close.filter((e) => e.run.runId !== current);
    closing.forEach(closeSaved);
    if (who !== 'guest' && closing.length) {
      void flushOutbox(localStore(), who, (body) => rushApi.finish(auth(), body));
    }
    setPaused(resumable && resumable.run.runId !== current ? resumable : null);
  }, [tab, closeSaved, auth]);

  /** Stop playing locally: another tab has this run (or it was finished elsewhere). */
  const abandon = useCallback(() => {
    clearTimers();
    genRef.current += 1;
    knownRef.current = null;
    setCountdown(null);
    dispatch({ type: 'RESET' });
    refreshPaused(false);
  }, [clearTimers, refreshPaused]);

  const beginRun = useCallback(() => {
    clearTimers();
    genRef.current += 1;
    finishedRef.current = null;
    topUpRef.current = false;
    setResultsClosed(false);
    setGuestBefore(loadGuestBests());
    setFinishFailed(false);
    setRefusal(null);
    setCountdown(null);
    setPaused(null);
    return genRef.current;
  }, [clearTimers]);

  // 3-2-1-Go!: a new run's puzzle fades in during "3"; GO starts (or resumes) the clock.
  const countdownToGo = useCallback(() => {
    const step = TIMINGS.COUNTDOWN_STEP;
    const t0 = TIMINGS.COUNTDOWN_LEAD_IN;
    later(t0, () => setCountdown(3));
    later(t0 + TIMINGS.REVEAL_IN_THREE, () => dispatch({ type: 'PUZZLE_REVEALED' }));
    later(t0 + step, () => setCountdown(2));
    later(t0 + 2 * step, () => setCountdown(1));
    later(t0 + 3 * step, () => {
      setCountdown('go');
      dispatch({ type: 'GO', now: now(), wallNow: Date.now() });
      play('move');
    });
    later(t0 + 3 * step + TIMINGS.GO_VISIBLE, () => setCountdown(null));
  }, [later, play]);

  const start = useCallback(async (mode: RushMode) => {
    const gen = beginRun();
    saveLastMode(mode);
    dispatch({ type: 'START_REQUESTED', mode });

    let pack = nextPackRef.current ?? fetchPack();
    let puzzles: RushPuzzle[] | null = null;
    for (let tries = 0; tries < 2 && !puzzles; tries += 1) {
      try {
        puzzles = await pack.promise;
      } catch {
        if (tries === 0) pack = fetchPack();
      }
    }
    // Left while the pack loaded: no ticket taken, nothing saved.
    if (gen !== genRef.current || !mountedRef.current) return;
    if (!puzzles?.length) {
      nextPackRef.current = null;
      dispatch({ type: 'START_FAILED', error: 'network' });
      return;
    }
    // The day's start ticket (school plan: 3 runs a day), once the pack is in hand.
    const ticket = await requestStartTicket('puzzle_rush', auth().getToken);
    if (gen !== genRef.current) return;
    if (!ticket.ok) {
      nextPackRef.current = pack; // not played: the next start uses it
      setRefusal(ticket);
      dispatch({ type: 'START_FAILED', error: 'ticket' });
      return;
    }
    const started: RunAction = { type: 'RUN_STARTED', runId: newRunId(), seed: pack.seed, puzzles };
    track(ANALYTICS_EVENTS.PUZZLE_RUSH_STARTED, { mode });
    if (!mountedRef.current) {
      // Left while the ticket was in flight: the ticket is spent, so keep the run for later.
      persist(runReducer(runReducer(initialRunState(mode), { type: 'START_REQUESTED', mode }), started), false);
      window.dispatchEvent(new Event(SAVED_EVENT));
      return;
    }
    dispatch(started);
    // Play Again's pack, fetched during the countdown (never mid-run).
    nextPackRef.current = fetchPack();
    countdownToGo();
  }, [auth, beginRun, countdownToGo, persist]);

  /** Resume the paused run: 3-2-1, then the same puzzle and clock. No new ticket. */
  const resume = useCallback(() => {
    const store = rawLocalStore();
    const who = ownerRef.current;
    const claimed = paused && store && who ? claimSavedRun(store, who, tab, paused.run.runId, Date.now()) : null;
    if (!claimed) {
      refreshPaused();
      return;
    }
    beginRun();
    knownRef.current = { runId: claimed.run.runId, rev: claimed.rev };
    dispatch({ type: 'RUN_RESTORED', snapshot: claimed.run });
    countdownToGo();
  }, [paused, tab, refreshPaused, beginRun, countdownToGo]);

  /** End the paused run where it was left: recorded, then the normal results. */
  const endPaused = useCallback(() => {
    const store = rawLocalStore();
    const who = ownerRef.current;
    const claimed = paused && store && who ? claimSavedRun(store, who, tab, paused.run.runId, Date.now()) : null;
    if (!claimed) {
      refreshPaused();
      return;
    }
    beginRun();
    knownRef.current = { runId: claimed.run.runId, rev: claimed.rev };
    dispatch({ type: 'RUN_CLOSED', snapshot: claimed.run, now: now(), wallNow: Date.now() });
  }, [paused, tab, refreshPaused, beginRun]);

  // Saved runs, once Clerk says whose they are; again when a bfcache page comes back
  // or a run was saved by an instance that unmounted mid-start.
  useEffect(() => {
    if (!owner) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync with saved runs in localStorage
    refreshPaused();
    const refreshIfIdle = () => {
      if (!inRunPhase(stateRef.current)) refreshPaused();
    };
    window.addEventListener('pageshow', refreshIfIdle);
    window.addEventListener(SAVED_EVENT, refreshIfIdle);
    return () => {
      window.removeEventListener('pageshow', refreshIfIdle);
      window.removeEventListener(SAVED_EVENT, refreshIfIdle);
    };
  }, [owner, refreshPaused]);

  // Save the run on every change while it is on screen (held by this tab).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another tab took the run (localStorage)
    if (inRunPhase(state) && persist(state, !hidden()) === 'lost') abandon();
  }, [state, persist, abandon]);

  // Heartbeat: bounds the clock a killed page loses, and keeps this tab's lease.
  const running = inRunPhase(state);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      if (persist(stateRef.current, !hidden()) === 'lost') abandon();
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [running, persist, abandon]);

  // Hidden: the clock keeps running, but the run is left for any tab to resume if this page dies.
  // Leaving the page (pagehide; also bfcache): save, then park on the "Run paused" card.
  useEffect(() => {
    const onVisibility = () => {
      if (inRunPhase(stateRef.current) && persist(stateRef.current, !hidden()) === 'lost') abandon();
    };
    const onPageHide = () => {
      if (!inRunPhase(stateRef.current)) return;
      const res = persist(stateRef.current, false);
      if (res === 'saved' || res === 'lost') abandon();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [persist, abandon]);

  // Unmount (another section): save and let go of the run.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (inRunPhase(stateRef.current)) persist(stateRef.current, false);
    };
  }, [persist]);

  const onMove = useCallback((from: Key, to: Key, promotion?: string) => {
    dispatch({ type: 'USER_MOVED', uci: `${from}${to}${promotion ?? ''}`, now: now() });
  }, []);

  // Feedback pipeline after each judged move: sounds, then the reply or the next puzzle.
  useEffect(() => {
    const o = state.outcome;
    if (!o || outcomeRef.current === o) return;
    outcomeRef.current = o;
    play(o.capture ? 'capture' : 'move');
    if (o.result === 'wrong') play('clank');
    else if (o.result === 'solved') play('success');
    if (state.phase === 'over') return;
    if (o.result === 'correct') {
      later(TIMINGS.BADGE_HOLD_OK, () => {
        dispatch({ type: 'REPLY_PLAYED' });
        play('move');
      });
    } else {
      later(o.result === 'solved' ? TIMINGS.BADGE_HOLD_OK : TIMINGS.BADGE_HOLD_FAIL, () => dispatch({ type: 'ADVANCE' }));
    }
  }, [state.outcome, state.phase, later, play]);

  // A puzzle mounted mid-run (after ADVANCE or a stalled top-up): fade in, then the setup move.
  const midRunMount = state.phase === 'playing' && state.covered ? state.boardKey : null;
  useEffect(() => {
    if (midRunMount === null) return;
    later(TIMINGS.BOARD_CLEAR, () => dispatch({ type: 'PUZZLE_REVEALED' }));
    later(TIMINGS.BOARD_CLEAR + TIMINGS.FADE_IN, () => {
      dispatch({ type: 'SETUP_PLAYED' });
      play('move');
    });
  }, [midRunMount, later, play]);

  // Pack top-up: background, silent retries; the board only waits if the pack runs dry.
  const topUpAt = (state.phase === 'playing' || state.phase === 'countdown') && state.puzzle
    ? topUpFrom(state.pack.length, state.puzzle.index) : null;
  const seed = state.seed;
  useEffect(() => {
    if (topUpAt === null || !seed || topUpRef.current) return;
    topUpRef.current = true;
    const gen = genRef.current;
    const attempt = (failures: number) => {
      rushApi.pack(seed, topUpAt).then((r) => {
        if (gen !== genRef.current) return;
        topUpRef.current = false;
        dispatch({ type: 'PACK_EXTENDED', puzzles: r.puzzles });
      }).catch(() => {
        if (gen === genRef.current) later(retryDelay(failures), () => attempt(failures + 1));
      });
    };
    attempt(0);
  }, [topUpAt, seed, later]);

  // Local clock: timed modes end exactly at the deadline.
  useEffect(() => {
    if (state.phase !== 'playing' || state.deadlineMs === null) return;
    const deadline = state.deadlineMs;
    let t: ReturnType<typeof setTimeout>;
    const check = () => {
      const n = now();
      if (n >= deadline) dispatch({ type: 'TIME_UP', now: n });
      else t = setTimeout(check, deadline - n);
    };
    t = setTimeout(check, deadline - now());
    return () => clearTimeout(t);
  }, [state.phase, state.deadlineMs]);

  const quit = useCallback(() => {
    if (stateRef.current.phase !== 'playing') return;
    dispatch({ type: 'QUIT', now: now() });
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    genRef.current += 1;
    setCountdown(null);
    dispatch({ type: 'RESET' });
    refreshPaused();
  }, [clearTimers, refreshPaused]);

  // Run over, once per run, after paint: the results modal has already
  // rendered from local state in the run-ending frame (no state is set here
  // before paint). Guests: persist the bests. Signed-in: queue + send /finish;
  // ranks / PB merge in when it returns.
  useEffect(() => {
    if (state.phase !== 'over' || !state.runId || finishedRef.current === state.runId) return;
    const runId = state.runId;
    finishedRef.current = runId;
    clearTimers();
    /* eslint-disable react-hooks/set-state-in-effect -- run-over sync with localStorage */
    // Another tab resumed (or already recorded) this run: it is theirs to record.
    const store = rawLocalStore();
    if (store && runTakenOver(findSavedRun(store, runId), tab, Date.now(), lastRev(runId))) {
      abandon();
      return;
    }
    knownRef.current = null;
    track(ANALYTICS_EVENTS.PUZZLE_RUSH_FINISHED, {
      mode: state.mode,
      score: state.score,
      end_reason: state.endReason,
    });
    setCountdown(null);
    if (!isSignedIn) {
      recordGuestScore(state.mode, state.score);
      if (store) removeSavedRun(store, runId);
      setRecordedRun(runId);
      return;
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    const body = finishRequest(state);
    const outbox = localStore();
    if (body && userId) enqueueFinish(outbox, userId, body);
    if (store) removeSavedRun(store, runId);
    if (!body || !userId) return;
    rushApi.finish(auth(), body).then((res) => {
      dequeueFinish(outbox, runId);
      if (stateRef.current.runId !== runId) return;
      dispatch({ type: 'FINISH_RESULT', results: res });
      setRecordedRun(runId);
    }).catch(() => {
      if (stateRef.current.runId === runId) setFinishFailed(true);
    });
  }, [state, isSignedIn, userId, auth, clearTimers, tab, abandon]);

  // Coach toast auto-dismiss.
  useEffect(() => {
    if (!state.coach) return;
    const seq = state.coach.seq;
    const t = setTimeout(() => dispatch({ type: 'COACH_DISMISS', seq }), TIMINGS.COACH_VISIBLE);
    return () => clearTimeout(t);
  }, [state.coach]);

  const isGuest = !isSignedIn;
  const over = state.phase === 'over';
  const closeResults = useCallback(() => setResultsClosed(true), []);
  // Stable while the finished run sits still: Retry mode derives its board from these.
  const review = useMemo(() => (over ? reviewAttempts(state) : []), [over, state]);
  const guestResult = isGuest && over && guestBefore ? applyGuestScore(guestBefore[state.mode], state.score) : null;

  return {
    state,
    tiles: resultTiles(state),
    review,
    countdown,
    showResults: over && !resultsClosed,
    closeResults,
    isPb: isGuest ? Boolean(guestResult?.isPb) : Boolean(state.results?.is_new_pb),
    isGuest,
    /** Guests: this mode's on-device bests including the finished run. */
    guestBest: guestResult?.best ?? null,
    /** Signed-in: /runs/finish hasn't answered yet. */
    ranksPending: !isGuest && over && recordedRun !== state.runId && !finishFailed,
    /** The finished run is on the server (signed-in) / on the device (guest). */
    recorded: over && recordedRun === state.runId,
    /** Why the last start was refused by its ticket (daily limit / paused), else null. */
    refusal,
    /** A run left mid-way on this device ("Run paused"), shown while idle. */
    paused: state.phase === 'idle' ? paused?.run ?? null : null,
    resume,
    endPaused,
    start,
    onMove,
    quit,
    reset,
    auth,
  };
}
