'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { warmHandlers, warmWhenIdle } from '@/lib/cache/warmup';
import { useTranslations } from 'next-intl';
import { Check, Crown, Lock } from 'lucide-react';

interface Lesson {
  id: string;
  slug: string;
  title: string;
  isCompleted: boolean;
  isLocked: boolean;
  isCurrent: boolean;
}

interface Course {
  id: string;
  slug: string;
  title: string;
  level: 'beginner' | 'intermediate' | 'advanced' | 'master' | 'expert' | 'legendary' | 'grandmaster';
  progress: number;
  lessons: Lesson[];
  isLocked: boolean;
  /** Locked by the restricted-member ceiling (not ordinary progression). */
  isCeilingLocked?: boolean;
}

interface LessonPathProps {
  courses: Course[];
  courseSlug?: string;
  /** Hint shown under a ceiling-locked course ("Available with an active membership"). */
  ceilingHint?: string;
  /** Invoked when a ceiling-locked course is clicked — opens the upgrade modal. */
  onCeilingLockClick?: () => void;
}

// One accent for every level — the level reads from its label and icon, not a hue.
const pathColors = {
  bg: 'bg-brand-600',
  border: 'border-brand-500',
  text: 'text-brand-600',
  light: 'bg-brand-100',
  glow: 'shadow-brand-400/50',
};

const levelIcons: Record<string, string> = {
  beginner: '\u265F\uFE0E',
  intermediate: '♞',
  advanced: '♝',
  master: '♜',
  expert: '♛',
  legendary: '♚',
  grandmaster: '♔',
};

// Drawn, not a font glyph: no Chess Empire font has U+265F, and the fallback font iOS
// picks for it sits the pawn off-centre in the round node. The ink box is centred in the viewBox.
function PawnIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden data-icon="pawn">
      <circle cx="12" cy="6" r="3.25" />
      <path d="M9.4 10h5.2l-.5 1.6c1.6 1.4 2.4 3.6 2.6 6.4H7.3c.2-2.8 1-5 2.6-6.4L9.4 10Z" />
      <rect x="5.5" y="18.75" width="13" height="2.5" rx="1.25" />
    </svg>
  );
}

const levelKeys = ['beginner', 'intermediate', 'advanced', 'master', 'expert', 'legendary', 'grandmaster'] as const;

// Group courses by level for section dividers
function groupByLevel(courses: Course[]): { level: string; courses: Course[] }[] {
  const groups: { level: string; courses: Course[] }[] = [];
  let currentLevel = '';

  for (const course of courses) {
    if (course.level !== currentLevel) {
      currentLevel = course.level;
      groups.push({ level: currentLevel, courses: [course] });
    } else {
      groups[groups.length - 1].courses.push(course);
    }
  }

  return groups;
}

// Get zigzag X offset for a node at a given global index
function getZigzagOffset(index: number): string {
  // Odd nodes go left, even nodes go right (Duolingo-style)
  if (index % 2 === 0) return 'translate-x-10';
  return '-translate-x-10';
}

export function LessonPath({ courses, courseSlug, ceilingHint, onCeilingLockClick }: LessonPathProps) {
  const t = useTranslations('learn');
  const groups = groupByLevel(courses);
  // The "continue" course is the likeliest next click: warm its data when idle.
  const continueSlug = courses.find(c => !c.isLocked && c.progress < 100)?.slug;
  useEffect(() => (continueSlug ? warmWhenIdle(`/learn/${continueSlug}`) : undefined), [continueSlug]);
  let globalIndex = 0;

  return (
    <div className="flex flex-col items-center py-6 relative">
      {groups.map((group, groupIndex) => (
        <div key={group.level} className="flex flex-col items-center w-full">
          {/* Section divider */}
          <div className="flex items-center gap-3 w-full max-w-xs mb-6 mt-2">
            <div className="flex-1 h-px bg-gray-200" />
            <span className={`text-xs font-bold uppercase tracking-wider ${pathColors.text}`}>
              {levelIcons[group.level]} {t(group.level as any)}
            </span>
            <div className="flex-1 h-px bg-gray-200" />
          </div>

          {group.courses.map((course, courseIndexInGroup) => {
            const nodeIndex = globalIndex++;
            const isCurrent = !course.isLocked && course.progress > 0 && course.progress < 100;
            const isNext = !course.isLocked && course.progress === 0;
            const isActive = isCurrent || isNext;
            const isCompleted = course.progress === 100;
            const isFirst = nodeIndex === 0 && groupIndex === 0;

            // Find the first active (non-locked, non-completed) course
            const firstActiveCourse = courses.find(c => !c.isLocked && c.progress < 100);
            const isCurrentActive = firstActiveCourse?.id === course.id;

            return (
              <div key={course.id} className="flex flex-col items-center">
                {/* SVG curved connector to previous node */}
                {!(isFirst && courseIndexInGroup === 0) && (
                  <svg width="120" height="48" viewBox="0 0 120 48" className="my-1" aria-hidden="true">
                    <path
                      d={nodeIndex % 2 === 0
                        ? 'M 20 0 C 20 24, 100 24, 100 48'
                        : 'M 100 0 C 100 24, 20 24, 20 48'
                      }
                      fill="none"
                      style={{ stroke: isCompleted || isActive ? 'var(--brand-alt-400)' : '#d1d5db' }}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray={isActive ? '6 4' : 'none'}
                    />
                  </svg>
                )}

                {/* Course node with zigzag offset */}
                <div className={`flex flex-col items-center transition-transform ${getZigzagOffset(nodeIndex)}`}>
                  <CourseNode
                    course={course}
                    isExpanded={course.slug === courseSlug}
                    courseIndex={nodeIndex}
                    isCurrentActive={isCurrentActive}
                    ceilingHint={ceilingHint}
                    onCeilingLockClick={onCeilingLockClick}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface CourseNodeProps {
  course: Course;
  isExpanded: boolean;
  courseIndex: number;
  isCurrentActive: boolean;
  ceilingHint?: string;
  onCeilingLockClick?: () => void;
}

function CourseNode({ course, isExpanded, courseIndex, isCurrentActive, ceilingHint, onCeilingLockClick }: CourseNodeProps) {
  const t = useTranslations('learn');
  const colors = pathColors;
  const isCompleted = course.progress === 100;
  const icon = course.level === 'beginner' ? null : levelIcons[course.level] ?? null;
  const isCeilingLocked = !!course.isCeilingLocked;

  const handleLockedClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isCeilingLocked) onCeilingLockClick?.();
  };

  return (
    <div className="flex flex-col items-center">
      <Link
        href={course.isLocked ? '#' : `/learn/${course.slug}`}
        {...(course.isLocked ? {} : warmHandlers(`/learn/${course.slug}`))}
        className={`relative flex items-center justify-center w-20 h-20 rounded-full transition-all duration-300 ${
          course.isLocked
            ? isCeilingLocked
              ? 'bg-brand-50 cursor-pointer border-4 border-brand-200 hover:scale-105 active:scale-95'
              : 'bg-gray-200 cursor-not-allowed border-4 border-gray-300'
            : isCompleted
            ? `${colors.bg} border-4 border-white shadow-lg`
            : isCurrentActive
            ? `${colors.light} border-4 ${colors.border} shadow-lg ${colors.glow} animate-pulse`
            : `bg-white border-4 ${colors.border} hover:scale-105 active:scale-95 shadow-md`
        }`}
        aria-label={course.title}
        onClick={course.isLocked ? handleLockedClick : undefined}
      >
        {/* Progress ring for non-locked, non-completed courses */}
        {!course.isLocked && !isCompleted && course.progress > 0 && (
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 80 80">
            <circle
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              className="text-gray-200"
            />
            <circle
              cx="40"
              cy="40"
              r="36"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeDasharray={`${course.progress * 2.26} 226`}
              strokeLinecap="round"
              className={colors.text}
            />
          </svg>
        )}

        {/* Icon content */}
        {course.isLocked ? (
          <Lock className={`h-6 w-6 ${isCeilingLocked ? 'text-brand-500' : 'text-gray-400'}`} aria-hidden />
        ) : isCompleted ? (
          <Crown className="h-8 w-8" aria-hidden />
        ) : (
          icon ? (
            <span className="text-3xl relative z-10">{icon}</span>
          ) : (
            <PawnIcon className="h-8 w-8 relative z-10" />
          )
        )}
      </Link>

      {/* Course title */}
      <div className="mt-2 text-center max-w-[120px]">
        <div className={`text-sm font-semibold ${course.isLocked ? 'text-gray-400' : 'text-gray-800'}`}>
          {course.title}
        </div>
        {isCeilingLocked && ceilingHint && (
          <button
            type="button"
            onClick={onCeilingLockClick}
            className="mt-1 text-xs font-medium text-brand-600 hover:underline"
          >
            {ceilingHint}
          </button>
        )}
      </div>

      {/* START / CONTINUE button for current active course */}
      {isCurrentActive && !course.isLocked && (
        <Link
          href={`/learn/${course.slug}`}
          {...warmHandlers(`/learn/${course.slug}`)}
          className={`mt-2 px-5 py-1.5 rounded-full text-xs font-bold uppercase tracking-wide text-white ${colors.bg} shadow-md hover:shadow-lg hover:scale-105 active:scale-95 transition-all`}
        >
          {course.progress > 0 ? t('continue') : t('start')}
        </Link>
      )}

      {/* Expanded lessons view */}
      {isExpanded && !course.isLocked && course.lessons.length > 0 && (
        <div className="mt-4 flex flex-col items-center">
          <div className="w-0.5 h-4 bg-gray-300" />
          {course.lessons.map((lesson, index) => (
            <div key={lesson.id} className="flex flex-col items-center">
              <LessonNode lesson={lesson} courseSlug={course.slug} colors={colors} />
              {index < course.lessons.length - 1 && (
                <div className="w-0.5 h-4 bg-gray-300" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface LessonNodeProps {
  lesson: Lesson;
  courseSlug: string;
  colors: typeof pathColors;
}

function LessonNode({ lesson, courseSlug, colors }: LessonNodeProps) {
  const nodeContent = (
    <div
      className={`w-14 h-14 rounded-xl flex items-center justify-center shadow-md transition-all duration-200 ${
        lesson.isLocked
          ? 'bg-gray-200 cursor-not-allowed'
          : lesson.isCompleted
          ? `${colors.bg} text-white`
          : lesson.isCurrent
          ? `${colors.light} ${colors.border} border-2 animate-pulse`
          : `bg-white ${colors.border} border-2`
      } ${!lesson.isLocked && 'hover:scale-105 active:scale-95'}`}
    >
      {lesson.isLocked ? (
        <Lock className="h-4 w-4 text-gray-400" aria-hidden />
      ) : lesson.isCompleted ? (
        <Check className="h-5 w-5" aria-hidden />
      ) : (
        <PawnIcon className={`h-6 w-6 ${colors.text}`} />
      )}
    </div>
  );

  return (
    <div className="flex flex-col items-center">
      {lesson.isLocked ? (
        nodeContent
      ) : (
        <Link href={`/learn/${courseSlug}/${lesson.slug}`} {...warmHandlers(`/learn/${courseSlug}/${lesson.slug}`)}>
          {nodeContent}
        </Link>
      )}
      <span
        className={`mt-1 text-xs text-center max-w-[80px] truncate ${
          lesson.isLocked ? 'text-gray-400' : 'text-gray-600'
        }`}
      >
        {lesson.title}
      </span>
    </div>
  );
}

// Simpler horizontal path for course overview
interface HorizontalLessonPathProps {
  lessons: Lesson[];
  courseSlug: string;
  level: 'beginner' | 'intermediate' | 'advanced' | 'master' | 'expert' | 'legendary' | 'grandmaster';
}

export function HorizontalLessonPath({ lessons, courseSlug, level }: HorizontalLessonPathProps) {
  const colors = pathColors;

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-2 px-4 -mx-4">
      {lessons.map((lesson, index) => (
        <div key={lesson.id} className="flex items-center shrink-0">
          <Link
            href={lesson.isLocked ? '#' : `/learn/${courseSlug}/${lesson.slug}`}
            {...(lesson.isLocked ? {} : warmHandlers(`/learn/${courseSlug}/${lesson.slug}`))}
            className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-all ${
              lesson.isLocked
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                : lesson.isCompleted
                ? `${colors.bg} text-white`
                : lesson.isCurrent
                ? `${colors.light} ${colors.text} ring-2 ring-offset-2 ${colors.border.replace('border', 'ring')}`
                : `bg-white border-2 ${colors.border} ${colors.text}`
            }`}
          >
            {lesson.isLocked ? <Lock className="h-4 w-4" aria-hidden /> : lesson.isCompleted ? <Check className="h-4 w-4" aria-hidden /> : index + 1}
          </Link>
          {index < lessons.length - 1 && (
            <div
              className={`w-4 h-0.5 ${
                lesson.isCompleted ? colors.bg : 'bg-gray-300'
              }`}
            />
          )}
        </div>
      ))}
    </div>
  );
}
