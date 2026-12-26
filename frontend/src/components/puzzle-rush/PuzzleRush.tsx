'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useAuth } from '@clerk/nextjs';
import { usePuzzleRush } from '@/hooks/usePuzzleRush';
import { rushApi } from '@/lib/puzzle-rush/api';
import { puzzleRushBestsQuery } from '@/lib/cache/queries';
import { invalidateAfter } from '@/lib/cache/invalidation';
import { useQueryDef } from '@/lib/cache/useCachedQuery';
import { STARTING_FEN } from '@/lib/puzzle-rush/runReducer';
import { hasSeenRules, loadGuestBests, loadLastMode, markRulesSeen, DEFAULT_MODE } from '@/lib/puzzle-rush/storage';
import type { BestsResponse, RushMode } from '@/lib/puzzle-rush/types';
import { rushDisplay } from './fonts';
import ModeSelect from './ModeSelect';
import PausedCard, { pausedClockMs } from './PausedCard';
import RulesModal from './RulesModal';
import ResultsModal from './ResultsModal';
import Leaderboard, { type BoardScope } from './Leaderboard';
import RunSummary, { RetryBanner, RetryControls, useRetry } from './RunSummary';
import RushBoard from './RushBoard';
import { CoachToast, LOGO_SRC, ResultsGrid, ScoreTile, StrikesTile, TimerTile } from './RunTiles';
import styles from './PuzzleRush.module.css';
import { Flag } from 'lucide-react';
import { brandFor } from '@/theme/brand';
import { useSiteTheme } from '@/theme/SiteThemeContext';

const SIGN_IN_HREF = '/sign-in?redirect_url=/games/puzzlerush';
async function firePbConfetti(colors: string[]) {
  const confetti = (await import('canvas-confetti')).default;
  confetti({ particleCount: 90, spread: 80, startVelocity: 42, origin: { x: 0.5, y: 0.55 }, colors, zIndex: 1400 });
}

function Brand({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('puzzleRush');
  return (
    <div className={styles.brand}>
      <span className={styles.mark}>
        <Image src={LOGO_SRC} alt="Chesster" width={46} height={46} unoptimized priority />
      </span>
      <div>
        <h1 className={styles.brandTitle}>{t('title')}</h1>
        {!compact && <p className={styles.brandSub}>{t('subtitle')}</p>}
      </div>
    </div>
  );
}

export default function PuzzleRush() {
  const t = useTranslations('puzzleRush');
  const { userId } = useAuth();
  const [mode, setMode] = useState<RushMode>(DEFAULT_MODE);
  const [tab, setTab] = useState<'play' | 'leaderboard'>('play');
  const [boardScope, setBoardScope] = useState<BoardScope>('global');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [guestBests, setGuestBests] = useState<BestsResponse | null>(null);

  const rush = usePuzzleRush(DEFAULT_MODE);
  const siteTheme = useSiteTheme();
  const { state, tiles, countdown, showResults, closeResults, isPb, isGuest, auth } = rush;
  const review = useRetry(state.phase === 'over' ? state.runId : null, rush.review, tiles);

  // localStorage-backed choices only after mount (SSR renders the defaults, so
  // reading them during render would cause a hydration mismatch).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-hydration sync from localStorage
    setMode(loadLastMode());
    if (!hasSeenRules()) setRulesOpen(true);
  }, []);

  const runOver = state.phase === 'over';
  // Refetch bests / boards once each finished run has been recorded.
  const finishedRun = rush.recorded ? state.runId ?? '' : '';

  // Signed in: last-seen bests from the client cache at once, refreshed in
  // the background and after each recorded run. Guests: on-device bests.
  const serverBests = useQueryDef(
    isGuest ? null : puzzleRushBestsQuery<BestsResponse>(() => rushApi.bests(auth())),
  );
  useEffect(() => {
    if (finishedRun && !isGuest) void invalidateAfter('puzzleRushRunRecorded');
  }, [finishedRun, isGuest]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- guests read localStorage after mount / each run
    if (isGuest) setGuestBests(loadGuestBests());
  }, [isGuest, finishedRun]);
  const bests = isGuest ? guestBests : serverBests.data ?? null;

  useEffect(() => {
    if (showResults && isPb) void firePbConfetti(brandFor(siteTheme).confetti);
  }, [showResults, isPb, siteTheme]);

  const closeRules = useCallback(() => {
    markRulesSeen();
    setRulesOpen(false);
  }, []);

  const startRun = useCallback((m: RushMode) => {
    setMode(m);
    setTab('play');
    void rush.start(m);
  }, [rush]);

  const playAgain = useCallback(() => startRun(state.mode), [startRun, state.mode]);
  const newRush = useCallback(() => {
    setMode(state.mode);
    rush.reset();
  }, [rush, state.mode]);
  // Results modal → Retry mode on that puzzle.
  const { open: openReview } = review;
  const openPuzzle = useCallback((index: number) => {
    closeResults();
    setTab('play');
    openReview(index);
  }, [closeResults, openReview]);
  // Results modal → School tab of the leaderboard.
  const openSchoolBoard = useCallback(() => {
    closeResults();
    setBoardScope('school');
    setTab('leaderboard');
  }, [closeResults]);

  const inRun = state.phase === 'starting' || state.phase === 'countdown' || state.phase === 'playing';
  const turnSide = state.puzzle?.color;

  const turnLine = turnSide ? (
    <p className={styles.turn} data-testid="rush-turn">
      <b>{t(`run.${turnSide}`)}</b> {t('run.toMove')} · {t('run.rating', { rating: state.puzzle!.rating })}
    </p>
  ) : <p className={styles.turn} aria-hidden="true" />;

  const coachText = state.coach ? t(`coach.${state.coach.cue}`) : null;

  const tabs = (
    <div className={styles.tabs} role="tablist">
      {(['play', 'leaderboard'] as const).map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={tab === k}
          className={`${styles.tab} ${tab === k ? styles.tabActive : ''}`}
          onClick={() => setTab(k)}
        >
          {k === 'play' && runOver ? t('run.results') : t(`tabs.${k}`)}
        </button>
      ))}
    </div>
  );

  const school = state.results?.school;
  const leaderboard = (
    <Leaderboard
      initialScope={boardScope}
      students={school?.status === 'needs_student' ? school.candidates : undefined}
      mode={runOver ? state.mode : mode}
      auth={auth}
      isGuest={isGuest}
      userId={userId ?? null}
      signInHref={SIGN_IN_HREF}
      refreshKey={finishedRun}
    />
  );

  let body: React.ReactNode;
  // The frozen run board stays under the results modal: swapping to the
  // summary layout (a fresh board) in the run-ending frame would delay the
  // final ✕ and the modal. The summary takes over once the modal closes.
  if (inRun || (runOver && showResults)) {
    // S3–S7: countdown and the run itself.
    body = (
      <div className={styles.runLayout}>
        <div className={styles.runBoard}>
          <RushBoard
            key="run"
            fen={state.fen}
            orientation={state.orientation}
            lastMove={state.lastMove}
            movable={state.phase === 'playing' && !state.inputLocked}
            covered={state.covered}
            waiting={state.stalled}
            badge={state.badge}
            countdown={countdown}
            goLabel={t('run.go')}
            onMove={rush.onMove}
          />
          {turnLine}
        </div>
        <div className={styles.runTiles}>
          <ScoreTile score={state.score} />
          <TimerTile
            mode={state.mode}
            startedAtMs={state.startedAtMs}
            deadlineMs={state.deadlineMs}
            running={state.phase === 'playing' || state.phase === 'countdown'}
            frozenMs={state.resume ? pausedClockMs(state.mode, state.resume.elapsedMs) : null}
          />
          <StrikesTile strikes={state.strikes} />
        </div>
        <div className={styles.runExtras}>
          <ResultsGrid tiles={tiles} />
          {coachText && <CoachToast key={state.coach!.seq} text={coachText} />}
          <div className={styles.quitRow}>
            <button type="button" className={styles.textButton} onClick={rush.quit} disabled={state.phase !== 'playing'}>
              <Flag size="1em" aria-hidden style={{ verticalAlign: '-0.125em', marginRight: 4 }} />
              {t('run.quit')}
            </button>
          </div>
        </div>
      </div>
    );
  } else if (runOver) {
    // S8 / S10: frozen board (or the puzzle in Retry mode) + summary.
    const rb = review.board;
    body = (
      <div className={styles.layout}>
        <div className={styles.boardCol}>
          {rb && <RetryBanner review={review} />}
          <RushBoard
            key="summary"
            fen={rb?.fen ?? state.fen}
            orientation={rb?.orientation ?? state.orientation}
            lastMove={rb ? rb.lastMove : state.lastMove}
            movable={rb?.movable ?? false}
            badge={rb ? rb.badge : state.badge}
            hintMove={rb?.hintMove}
            hintSquare={rb?.hintSquare}
            onMove={review.move}
          />
          {rb ? <RetryControls review={review} onPlayAgain={playAgain} /> : turnLine}
        </div>
        <section className={styles.panel}>
          <Brand compact />
          {tabs}
          {tab === 'play' ? (
            <RunSummary
              mode={state.mode}
              score={state.score}
              tiles={tiles}
              endReason={state.endReason}
              review={review}
              onPlayAgain={playAgain}
              onNewRush={newRush}
            />
          ) : leaderboard}
        </section>
      </div>
    );
  } else {
    // S1: mode select.
    body = (
      <div className={styles.layout}>
        <div className={`${styles.boardCol} ${styles.hideOnMobile}`}>
          <RushBoard key="menu" fen={STARTING_FEN} orientation="white" lastMove={null} movable={false} />
        </div>
        <section className={styles.panel}>
          <Brand />
          {tabs}
          {tab === 'play' && rush.paused ? (
            <PausedCard run={rush.paused} onResume={rush.resume} onEnd={rush.endPaused} />
          ) : tab === 'play' ? (
            <>
              <ModeSelect selected={mode} bests={bests} onSelect={setMode} />
              <button type="button" className={styles.cta} onClick={() => startRun(mode)}>
                {t('start')} →
              </button>
              {state.error && (
                <p className={styles.errorNote} role="alert" data-testid="rush-start-error">
                  {rush.refusal?.reason === 'daily_limit'
                    ? t('errors.dailyLimit', { used: rush.refusal.used, limit: rush.refusal.limit })
                    : rush.refusal?.reason === 'paused'
                      ? t('errors.paused')
                      : t('errors.start')}
                </p>
              )}
              <div className={styles.guestNote}>
                {isGuest && (
                  <>
                    <span>{t('guest.note')}</span>
                    <a className={styles.linkButton} href={SIGN_IN_HREF}>{t('guest.signIn')}</a>
                  </>
                )}
                <button type="button" className={styles.linkButton} onClick={() => setRulesOpen(true)}>
                  {t('howItWorks')}
                </button>
              </div>
            </>
          ) : leaderboard}
        </section>
      </div>
    );
  }

  return (
    <div className={`${styles.root} ${rushDisplay.variable}`}>
      <div className={styles.shell}>
        {body}
      </div>
      {rulesOpen && !inRun && <RulesModal onClose={closeRules} />}
      {showResults && runOver && (
        <ResultsModal
          mode={state.mode}
          score={state.score}
          tiles={tiles}
          outcomes={review.outcomes}
          results={state.results}
          endReason={state.endReason}
          isPb={isPb}
          isGuest={isGuest}
          guestBests={rush.guestBest}
          ranksPending={rush.ranksPending}
          onPlayAgain={playAgain}
          onNewRush={newRush}
          onClose={closeResults}
          onOpenPuzzle={openPuzzle}
          signInHref={SIGN_IN_HREF}
          school={isGuest || !state.runId ? undefined : { runId: state.runId, auth, onOpenBoard: openSchoolBoard }}
        />
      )}
    </div>
  );
}
