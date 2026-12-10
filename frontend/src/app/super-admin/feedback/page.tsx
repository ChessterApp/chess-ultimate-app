'use client';

import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import {
  FEEDBACK_STATUSES,
  FEEDBACK_TYPES,
  type BetaFeedbackRow,
  type FeedbackStatus,
} from '@/lib/beta-feedback';

type FeedbackItem = BetaFeedbackRow & { screenshot_urls: string[] };

const TYPE_BADGES: Record<string, string> = {
  bug: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  idea: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  general: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
};

function when(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function deviceLine(item: FeedbackItem): string {
  const d = item.device_info ?? {};
  return [
    d.appVersion && `app ${d.appVersion}`,
    d.androidVersion && `Android ${d.androidVersion}`,
    d.deviceModel,
    d.screen && `screen ${d.screen}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export default function SuperAdminFeedbackPage() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (type) params.set('type', type);
    (async () => {
      try {
        const res = await fetch(`/api/admin/beta-feedback?${params}`, { credentials: 'include' });
        if (!res.ok) throw new Error(`Loading failed (${res.status})`);
        const data = await res.json();
        if (!cancelled) setItems(data.feedback || []);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Loading failed');
          setItems([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, type]);

  const changeStatus = async (id: string, next: FeedbackStatus) => {
    const before = items;
    setItems(items.map((i) => (i.id === id ? { ...i, status: next } : i)));
    try {
      const res = await fetch('/api/admin/beta-feedback', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: next }),
      });
      if (!res.ok) throw new Error(`Update failed (${res.status})`);
    } catch (err) {
      setItems(before);
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const selectClass =
    'rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Beta feedback</h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          From chesster.io/beta-feedback (Android closed testing), newest first.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
          <option value="">All statuses</option>
          {FEEDBACK_STATUSES.map((s) => (
            <option key={s} value={s}>
              Status: {s}
            </option>
          ))}
        </select>
        <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
          <option value="">All types</option>
          {FEEDBACK_TYPES.map((t) => (
            <option key={t} value={t}>
              Type: {t}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {!loading && !error && items.length === 0 && <p className="text-sm text-gray-500">No feedback yet.</p>}

      <ul className="space-y-4" data-testid="feedback-list">
        {items.map((item) => (
          <li
            key={item.id}
            className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4"
          >
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${TYPE_BADGES[item.type] ?? ''}`}>
                {item.type}
              </span>
              {item.rating && (
                <span className="flex text-purple-500" aria-label={`${item.rating}/5`}>
                  {Array.from({ length: item.rating }, (_, i) => <Star key={i} className="h-3.5 w-3.5" fill="currentColor" aria-hidden />)}
                </span>
              )}
              <span className="text-gray-500">{when(item.created_at)}</span>
              {item.email && (
                <a href={`mailto:${item.email}`} className="text-purple-600 dark:text-purple-400 underline">
                  {item.email}
                </a>
              )}
              {item.clerk_id && <span className="font-mono text-xs text-gray-400">{item.clerk_id}</span>}
              <select
                aria-label={`Status of feedback ${item.id}`}
                value={item.status}
                onChange={(e) => changeStatus(item.id, e.target.value as FeedbackStatus)}
                className={`ml-auto ${selectClass}`}
              >
                {FEEDBACK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-gray-900 dark:text-gray-100">{item.message}</p>
            {deviceLine(item) && <p className="mt-2 text-xs text-gray-500">{deviceLine(item)}</p>}
            {item.screenshot_urls.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {item.screenshot_urls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs */}
                    <img
                      src={url}
                      alt={`Screenshot ${i + 1}`}
                      className="h-32 w-auto rounded border border-gray-200 dark:border-gray-700 object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
