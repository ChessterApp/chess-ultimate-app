'use client';

/**
 * Bottom sheet that shows the subscription plans in place, over the screen the
 * user was on (the dimmed content stays visible behind it). Used where a locked
 * feature used to navigate away to `/upgrade/continue` — that page is written
 * for paused school members and rendered blank inside the Android app.
 * Checkout itself is the shared `PlanPicker` (Whop).
 */
import { useEffect } from 'react';
import Image from 'next/image';
import { X } from 'lucide-react';
import PlanPicker from '@/components/access/PlanPicker';

interface PlansSheetProps {
  title: string;
  subtitle: string;
  closeLabel: string;
  footnote?: string;
  onClose: () => void;
}

export default function PlansSheet({ title, subtitle, closeLabel, footnote, onClose }: PlansSheetProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center">
      <div
        data-testid="plans-sheet-backdrop"
        className="absolute inset-0 bg-gray-900/55"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plans-sheet-title"
        className="relative w-full max-w-md rounded-t-[28px] bg-white px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-2xl"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-300" />
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-purple-50">
            <Image
              src="/static/images/chesster-logo-v3.png"
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="plans-sheet-title" className="text-xl font-bold leading-tight text-gray-900">
              {title}
            </h2>
            <p className="mt-1 text-sm text-gray-600">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <PlanPicker />
        {footnote && <p className="mt-3 text-center text-xs text-gray-500">{footnote}</p>}
      </div>
    </div>
  );
}
