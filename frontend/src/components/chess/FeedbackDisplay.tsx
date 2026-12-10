/**
 * FeedbackDisplay Component
 *
 * Displays feedback banners for chess move results (correct, incorrect, hint)
 * with animated slide-in transitions and appropriate colors/icons
 */

import React from 'react';
import { useTranslations } from 'next-intl';
import { Check, Lightbulb, X, type LucideIcon } from 'lucide-react';

export type FeedbackType = 'idle' | 'correct' | 'incorrect' | 'hint';

interface FeedbackDisplayProps {
  /** Current feedback state */
  feedback: FeedbackType;
  /** Optional custom message to display */
  message?: string;
  /** Optional CSS class name for styling */
  className?: string;
}

interface FeedbackConfig {
  icon: LucideIcon;
  color: string;
  title: string;
  defaultMessage: string;
}

/**
 * FeedbackDisplay component shows success/error/hint messages
 * with smooth animations
 */
export default function FeedbackDisplay({
  feedback,
  message,
  className = '',
}: FeedbackDisplayProps) {
  const t = useTranslations();

  const FEEDBACK_CONFIGS: Record<Exclude<FeedbackType, 'idle'>, FeedbackConfig> = {
    correct: {
      icon: Check,
      color: 'bg-green-500',
      title: t('lesson.feedback.correctTitle'),
      defaultMessage: t('lesson.feedback.correctMessage'),
    },
    incorrect: {
      icon: X,
      color: 'bg-red-500',
      title: t('lesson.feedback.incorrectTitle'),
      defaultMessage: t('lesson.feedback.incorrectMessage'),
    },
    hint: {
      icon: Lightbulb,
      color: 'bg-purple-500',
      title: t('lesson.feedback.hintTitle'),
      defaultMessage: t('lesson.feedback.hintMessage'),
    },
  };
  // Don't render anything if feedback is idle
  if (feedback === 'idle') {
    return null;
  }

  const config = FEEDBACK_CONFIGS[feedback];

  return (
    <div
      className={`
        banner-slide-in
        ${config.color}
        text-white
        p-4
        rounded-lg
        flex
        items-center
        space-x-3
        mt-4
        shadow-lg
        ${className}
      `}
      role="alert"
      aria-live="polite"
    >
      <config.icon className="h-6 w-6 shrink-0" aria-hidden />
      <div className="flex-1">
        <h4 className="font-bold text-lg">{config.title}</h4>
        <p className="text-sm">{message || config.defaultMessage}</p>
      </div>
    </div>
  );
}
