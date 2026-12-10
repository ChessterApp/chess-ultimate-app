'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import Image from 'next/image';
import { useUser } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import { Star } from 'lucide-react';
import {
  FEEDBACK_TYPES,
  HONEYPOT_FIELD,
  MAX_MESSAGE_LENGTH,
  MAX_SCREENSHOTS,
  MAX_SCREENSHOT_BYTES,
  SCREENSHOT_TYPES,
  isValidEmail,
  parseDeviceInfo,
  type DeviceInfo,
  type FeedbackType,
} from '@/lib/beta-feedback';

const TYPE_KEYS = { bug: 'typeBug', idea: 'typeIdea', general: 'typeGeneral' } as const;

function collectDeviceInfo(): DeviceInfo {
  const info = parseDeviceInfo(navigator.userAgent, window.location.search);
  const dpr = window.devicePixelRatio || 1;
  info.screen = `${window.screen.width}x${window.screen.height}@${dpr}x`;
  info.viewport = `${window.innerWidth}x${window.innerHeight}`;
  return info;
}

export default function BetaFeedbackForm() {
  const t = useTranslations('betaFeedbackPage');
  const { user } = useUser();

  const [type, setType] = useState<FeedbackType | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  // null until the tester types: shows the signed-in email meanwhile.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const email = typedEmail ?? user?.primaryEmailAddress?.emailAddress ?? '';

  const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (picked.some((f) => !SCREENSHOT_TYPES[f.type])) return setError(t('errorFileType'));
    if (picked.some((f) => f.size > MAX_SCREENSHOT_BYTES)) return setError(t('errorFileSize'));
    if (files.length + picked.length > MAX_SCREENSHOTS) {
      return setError(t('errorTooMany', { max: MAX_SCREENSHOTS }));
    }
    setError(null);
    setFiles([...files, ...picked]);
  };

  const validate = (): string | null => {
    if (!type) return t('errorType');
    if (!message.trim()) return t('errorMessage');
    if (message.trim().length > MAX_MESSAGE_LENGTH) return t('errorMessageLong', { max: MAX_MESSAGE_LENGTH });
    if (email.trim() && !isValidEmail(email.trim())) return t('errorEmail');
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = validate();
    if (invalid) return setError(invalid);
    setError(null);
    setStatus('sending');

    const body = new FormData();
    body.set('type', type!);
    if (rating) body.set('rating', String(rating));
    body.set('message', message.trim());
    body.set('email', email.trim());
    body.set(HONEYPOT_FIELD, honeypot);
    body.set('device_info', JSON.stringify(collectDeviceInfo()));
    for (const file of files) body.append('screenshots', file);

    try {
      const res = await fetch('/api/beta-feedback', { method: 'POST', body });
      if (!res.ok) {
        setError(res.status === 429 ? t('errorRateLimited') : t('errorGeneric'));
        setStatus('idle');
        return;
      }
      setStatus('sent');
    } catch {
      setError(t('errorGeneric'));
      setStatus('idle');
    }
  };

  const reset = () => {
    setType(null);
    setRating(null);
    setMessage('');
    setFiles([]);
    setError(null);
    setStatus('idle');
  };

  const pill = (active: boolean) =>
    `rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
      active
        ? 'border-purple-600 bg-purple-600 text-white'
        : 'border-gray-300 bg-white text-gray-700 hover:border-purple-400'
    }`;
  const fieldClass =
    'mt-2 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-200';

  const header = (
    <div className="flex items-center gap-4">
      <Image
        src="/static/images/chesster-logo-v3.png"
        alt="Chesster"
        width={64}
        height={64}
        className="h-16 w-16 shrink-0"
      />
      <h1 className="text-3xl font-bold text-gray-900">
        {status === 'sent' ? t('thanksTitle') : t('title')}
      </h1>
    </div>
  );

  if (status === 'sent') {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-10 text-gray-800">
        {header}
        <p className="mt-6" role="status">{t('thanksBody')}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-8 rounded-full bg-purple-600 px-5 py-3 font-semibold text-white hover:bg-purple-700"
        >
          {t('sendAnother')}
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 text-gray-800">
      {header}
      <p className="mt-6">{t('intro')}</p>

      <form onSubmit={submit} noValidate className="mt-8 space-y-6">
        <fieldset>
          <legend className="font-semibold text-gray-900">{t('typeLabel')}</legend>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup">
            {FEEDBACK_TYPES.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={type === value}
                onClick={() => setType(value)}
                className={pill(type === value)}
              >
                {t(TYPE_KEYS[value])}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="font-semibold text-gray-900">{t('ratingLabel')}</legend>
          <div className="mt-2 flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={t('ratingStar', { count: n })}
                aria-pressed={rating === n}
                onClick={() => setRating(rating === n ? null : n)}
                className={`leading-none ${rating && n <= rating ? 'text-purple-400' : 'text-gray-300'}`}
              >
                <Star className="h-8 w-8" fill="currentColor" aria-hidden />
              </button>
            ))}
          </div>
        </fieldset>

        <label className="block">
          <span className="font-semibold text-gray-900">{t('messageLabel')}</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('messagePlaceholder')}
            rows={6}
            className={fieldClass}
          />
          <span
            className={`mt-1 block text-right text-xs ${
              message.trim().length > MAX_MESSAGE_LENGTH ? 'text-red-600' : 'text-gray-500'
            }`}
          >
            {t('charCount', { count: message.trim().length, max: MAX_MESSAGE_LENGTH })}
          </span>
        </label>

        <div>
          <label className="block">
            <span className="font-semibold text-gray-900">{t('screenshotsLabel', { max: MAX_SCREENSHOTS })}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={addFiles}
              disabled={files.length >= MAX_SCREENSHOTS}
              className="mt-2 block w-full text-sm text-gray-600 file:mr-3 file:rounded-full file:border-0 file:bg-purple-50 file:px-4 file:py-2 file:font-semibold file:text-purple-700"
            />
          </label>
          {files.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {files.map((file, i) => (
                <li key={`${file.name}-${i}`} className="flex items-center justify-between gap-2">
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles(files.filter((_, j) => j !== i))}
                    aria-label={t('removeScreenshot', { name: file.name })}
                    className="text-gray-500 hover:text-red-600"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <label className="block">
          <span className="font-semibold text-gray-900">{t('emailLabel')}</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setTypedEmail(e.target.value)}
            autoComplete="email"
            className={fieldClass}
          />
        </label>

        {/* Honeypot: hidden from people and assistive tech; bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Website
            <input
              type="text"
              name={HONEYPOT_FIELD}
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </label>
        </div>

        <p className="text-sm text-gray-500">{t('deviceNote')}</p>

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={status === 'sending'}
          className="w-full rounded-full bg-purple-600 px-5 py-3 font-semibold text-white hover:bg-purple-700 disabled:opacity-60"
        >
          {status === 'sending' ? t('submitting') : t('submit')}
        </button>
      </form>
    </main>
  );
}
