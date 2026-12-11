'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight, Globe } from 'lucide-react'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { localeNames, type Locale } from '@/i18n/config'

/**
 * "Language · Русский ›" row on the profile. Opens a bottom sheet with the
 * Settings language list; a pick switches at once and closes the sheet.
 */
export default function LanguageRow() {
  const t = useTranslations('settingsPage')
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const rowRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    rowRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    panelRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  return (
    <>
      <button
        ref={rowRef}
        type="button"
        data-testid="profile-language-row"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="w-full min-h-14 flex items-center gap-3 bg-white rounded-2xl shadow-md px-4 py-3 text-left hover:bg-gray-50 transition-colors"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50">
          <Globe className="h-5 w-5 text-purple-600" aria-hidden />
        </span>
        <span className="flex-1 font-semibold text-gray-900">{t('language')}</span>
        <span className="text-gray-500">{localeNames[locale as Locale] ?? locale}</span>
        <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden />
      </button>

      {/* Portalled: the page wrapper's enter animation would clip a fixed overlay. */}
      {open && createPortal(
        <div className="fixed inset-0 z-[60] flex items-end justify-center">
          <div
            data-testid="language-sheet-backdrop"
            className="animate-fade-in absolute inset-0 bg-gray-900/55"
            onClick={close}
            aria-hidden
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="language-sheet-title"
            className="animate-fade-in relative w-full max-w-md rounded-t-card bg-white px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-300" aria-hidden />
            <h2 id="language-sheet-title" className="mb-3 px-4 text-xl font-bold text-gray-900">
              {t('language')}
            </h2>
            <LanguageSwitcher variant="list" stacked label={t('language')} onPick={close} />
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
