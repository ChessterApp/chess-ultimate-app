'use client';

import { useTranslations } from 'next-intl';
import { Play } from 'lucide-react';
import { MAX_STRIKES, type RunSnapshot } from '@/lib/puzzle-rush/runReducer';
import { MODE_SECONDS, type RushMode } from '@/lib/puzzle-rush/types';
import { MODE_ICON } from './ModeSelect';
import { formatClock } from './RunTiles';
import styles from './PuzzleRush.module.css';

/** The clock a paused run shows: time left (timed modes) or time used (survival). */
export function pausedClockMs(mode: RushMode, elapsedMs: number): number {
  const seconds = MODE_SECONDS[mode];
  return seconds === null ? elapsedMs : Math.max(0, seconds * 1000 - elapsedMs);
}

interface Props {
  run: RunSnapshot;
  onResume: () => void;
  onEnd: () => void;
}

/** "Run paused": a run left mid-way on this device, with Resume / End run. */
export default function PausedCard({ run, onResume, onEnd }: Props) {
  const t = useTranslations('puzzleRush');
  const { Icon, tone } = MODE_ICON[run.mode];
  const survival = MODE_SECONDS[run.mode] === null;
  const hearts = Math.max(0, MAX_STRIKES - run.strikes);
  const stats = [
    { key: 'solved', label: t('paused.solved'), value: String(run.score) },
    { key: 'hearts', label: t('paused.hearts'), value: `${hearts} / ${MAX_STRIKES}` },
    {
      key: 'time',
      label: survival ? t('paused.timeUsed') : t('paused.timeLeft'),
      value: formatClock(pausedClockMs(run.mode, run.elapsedMs), survival ? 'down' : 'up'),
    },
  ];
  return (
    <section className={styles.paused} data-testid="rush-paused" aria-labelledby="rush-paused-title">
      <div className={styles.pausedHead}>
        <span className={`${styles.modeIcon} ${tone}`} aria-hidden="true">
          <Icon size="1em" />
        </span>
        <div className={styles.modeText}>
          <h2 id="rush-paused-title" className={styles.pausedTitle}>{t('paused.title')}</h2>
          <span className={styles.modeDesc}>{t(`modes.${run.mode}.title`)}</span>
        </div>
      </div>
      <p className={styles.pausedLead}>{t('paused.lead')}</p>
      <dl className={styles.pausedStats}>
        {stats.map((s) => (
          <div key={s.key} className={styles.pausedStat}>
            <dt>{s.label}</dt>
            <dd data-testid={`rush-paused-${s.key}`}>{s.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className={styles.cta} onClick={onResume}>
        <Play size="0.9em" fill="currentColor" aria-hidden style={{ display: 'inline-block', verticalAlign: '-0.1em', marginRight: 8 }} />
        {t('paused.resume')}
      </button>
      <button type="button" className={`${styles.ghostButton} ${styles.pausedEnd}`} onClick={onEnd}>
        {t('paused.end')}
      </button>
    </section>
  );
}
