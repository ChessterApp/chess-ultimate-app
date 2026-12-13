'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Flame } from 'lucide-react';
import type { WeekDot } from '@/lib/gamification/derived';

interface StreakBannerProps {
  streakDays: number;
  lastActivityDate?: string;
  showCalendar?: boolean;
  /** 'days' (default, legacy) or 'weeks' for tournament-week streaks (§5.5). */
  unit?: 'days' | 'weeks';
  /** Next streak milestone to earn, shown in weeks mode. */
  nextMilestone?: { weeks: number; reward: number } | null;
  /** This week's Mon–Sun activity (daily streak only), shown as a row of day dots. */
  weekDots?: WeekDot[];
}

export function StreakBanner({
  streakDays,
  lastActivityDate,
  showCalendar = false,
  unit = 'days',
  nextMilestone = null,
  weekDots,
}: StreakBannerProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const t = useTranslations('gamification');

  const isActiveToday = lastActivityDate
    ? new Date(lastActivityDate).toDateString() === new Date().toDateString()
    : false;

  // Tournament-week streak variant (CE surface / profile): weeks + next reward.
  if (unit === 'weeks') {
    return (
      <div data-ce-streak className="bg-white border border-gray-200 rounded-card p-4 text-gray-900">
        <div className="flex items-center gap-3">
          <StreakFlame active={streakDays > 0} />
          <div className="text-left">
            <div className="ce-heading text-2xl font-bold">
              {streakDays} {t('weekStreak')}!
            </div>
            <div className="text-sm text-gray-500">
              {nextMilestone
                ? t('nextReward', { weeks: nextMilestone.weeks })
                : streakDays > 0
                  ? t('keepItGoing')
                  : t('practiceToKeepStreak')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const getWeekDays = () => {
    const days = [];
    const today = new Date();
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - today.getDay() + 1); // Monday

    for (let i = 0; i < 7; i++) {
      const day = new Date(startOfWeek);
      day.setDate(startOfWeek.getDate() + i);
      days.push({
        label: [t('weekdays.mon'), t('weekdays.tue'), t('weekdays.wed'), t('weekdays.thu'), t('weekdays.fri'), t('weekdays.sat'), t('weekdays.sun')][i],
        date: day,
        isPast: day < today && day.toDateString() !== today.toDateString(),
        isToday: day.toDateString() === today.toDateString(),
        isCompleted: day <= today && streakDays > 0 &&
          (today.getTime() - day.getTime()) / (1000 * 60 * 60 * 24) < streakDays,
      });
    }
    return days;
  };

  return (
    <div data-ce-streak className="bg-white border border-gray-200 rounded-card p-4 text-gray-900">
      <button
        onClick={() => showCalendar && setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between"
      >
        <div className="flex items-center gap-3">
          <StreakFlame active={streakDays > 0} />
          <div className="text-left">
            <div className="ce-heading text-2xl font-bold">{streakDays} {t('dayStreak')}!</div>
            <div className="text-sm text-gray-500">
              {isActiveToday ? t('streakProtected') : t('practiceToKeepStreak')}
            </div>
          </div>
        </div>
        {showCalendar && (
          <svg
            className={`w-6 h-6 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        )}
      </button>

      {weekDots && weekDots.length > 0 && <WeekDotsRow dots={weekDots} />}

      {isExpanded && showCalendar && (
        <div className="mt-4 pt-4 border-t border-gray-100">
          <div className="text-sm text-gray-500 mb-2">{t('thisWeek')}</div>
          <div className="flex justify-between">
            {getWeekDays().map((day, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <span className="text-xs text-gray-500">{day.label}</span>
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    day.isCompleted
                      ? 'bg-brand-600 text-white'
                      : day.isToday
                      ? 'bg-white text-gray-900 ring-2 ring-brand-500'
                      : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {day.isCompleted ? '✓' : day.date.getDate()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function WeekDotsRow({ dots }: { dots: WeekDot[] }) {
  const t = useTranslations('gamification');
  return (
    <ol data-testid="streak-week-dots" aria-label={t('thisWeek')} className="mt-3 flex gap-1.5 pl-[60px]">
      {dots.map((d) => (
        <li
          key={d.day}
          data-ce-day={d.done ? 'done' : d.isToday ? 'today' : d.isFuture ? 'future' : 'missed'}
          aria-current={d.isToday ? 'date' : undefined}
          className="grid h-7 w-7 place-items-center rounded-full text-[11px] font-semibold"
        >
          <span aria-hidden>{t(`weekdays.${d.key}`)}</span>
          <span className="sr-only">{d.done ? '✓' : '–'}</span>
        </li>
      ))}
    </ol>
  );
}

function StreakFlame({ active }: { active: boolean }) {
  return (
    <div
      data-ce-flame
      className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center ${
        active ? 'bg-brand-100 text-brand-600' : 'bg-gray-100 text-gray-400'
      }`}
    >
      <Flame className="w-6 h-6" aria-hidden />
    </div>
  );
}

export function StreakMini({ streakDays }: { streakDays: number }) {
  return (
    <div className={`flex items-center gap-1.5 font-semibold ${streakDays > 0 ? 'text-brand-600' : 'text-gray-400'}`}>
      <Flame className="w-5 h-5" aria-hidden />
      <span>{streakDays}</span>
    </div>
  );
}
