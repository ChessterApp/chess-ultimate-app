'use client'

import { useState, useRef, useEffect } from 'react'
import { useLocale } from 'next-intl'
import { Check, ChevronDown, Globe } from 'lucide-react'
import { locales, localeNames, type Locale } from '@/i18n/config'
import { useLocaleSwitch } from '@/components/LocaleProvider'
import { track, ANALYTICS_EVENTS } from '@/lib/analytics/events'

interface LanguageSwitcherProps {
  /** `list`: an always-open radio group (Settings); the rest are dropdowns. */
  variant?: 'default' | 'minimal' | 'auth' | 'list'
  className?: string
  dropUp?: boolean
  align?: 'left' | 'right'
  /** Accessible name of the `list` radio group. */
  label?: string
  /** `list` only: one full-width row per language with a tick (sheets). */
  stacked?: boolean
  /** Called after any pick, e.g. to close the surface hosting the switcher. */
  onPick?: () => void
}

export default function LanguageSwitcher({
  variant = 'default',
  className = '',
  dropUp = false,
  align = 'right',
  label = 'Language',
  stacked = false,
  onPick,
}: LanguageSwitcherProps) {
  const currentLocale = useLocale()
  const { switchLocale, prefetchLocale, isSwitching: isPending } = useLocaleSwitch()
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleLocaleChange = (newLocale: Locale) => {
    setIsOpen(false)
    onPick?.()
    if (newLocale === currentLocale || isPending) return
    track(ANALYTICS_EVENTS.LANGUAGE_SWITCHED, {
      from: currentLocale,
      to: newLocale,
      surface: window.location.pathname === '/' ? 'landing' : window.location.pathname.split('/')[1],
    })
    // Swaps the text as soon as the messages are in; the server tree
    // catches up in the background, client state survives.
    void switchLocale(newLocale)
  }

  // Warm the other locales' messages so the swap is instant.
  const prefetchOthers = () => {
    for (const locale of locales) if (locale !== currentLocale) prefetchLocale(locale)
  }
  const toggle = () => {
    if (!isOpen) prefetchOthers()
    setIsOpen(!isOpen)
  }

  // Disabled while switching, so a second pick can't race the first.
  const triggerProps = {
    'aria-busy': isPending,
    disabled: isPending,
    onMouseEnter: prefetchOthers,
    onFocus: prefetchOthers,
  }
  const pendingClass = isPending ? ' opacity-60 cursor-wait' : ''

  const currentName = localeNames[currentLocale as Locale] || currentLocale.toUpperCase()

  if (variant === 'list') {
    return (
      <div
        role="radiogroup"
        aria-label={label}
        aria-busy={isPending}
        onMouseEnter={prefetchOthers}
        onFocus={prefetchOthers}
        className={`${stacked ? 'flex flex-col gap-1' : 'grid grid-cols-3 gap-3'} ${className}`}
      >
        {locales.map((locale) => {
          const selected = currentLocale === locale
          return (
            <button
              key={locale}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={isPending}
              onClick={() => handleLocaleChange(locale)}
              className={
                stacked
                  ? `flex min-h-14 w-full items-center justify-between rounded-xl px-4 text-left text-base font-semibold transition-colors${pendingClass} ${
                      selected ? 'bg-purple-50 text-gray-900' : 'text-gray-900 hover:bg-gray-50'
                    }`
                  : `rounded-xl px-3 py-3 text-sm font-medium transition-colors${pendingClass} ${
                      selected
                        ? 'bg-purple-50 text-purple-700 ring-2 ring-purple-500'
                        : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                    }`
              }
            >
              {localeNames[locale]}
              {stacked && selected && (
                <Check data-testid="language-tick" className="h-5 w-5 text-purple-600" aria-hidden />
              )}
            </button>
          )
        })}
      </div>
    )
  }

  if (variant === 'minimal') {
    return (
      <div ref={dropdownRef} className={`relative ${className}`}>
        <button
          onClick={toggle}
        {...triggerProps}
          className={`flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-gray-100 transition-colors text-gray-600${pendingClass}`}
          aria-label="Change language"
        >
          <Globe className="h-4 w-4" aria-hidden />
          <span className="text-sm font-semibold">{currentLocale === 'kz' ? 'KZ' : currentLocale.toUpperCase()}</span>
        </button>

        {isOpen && (
          <div className={`absolute ${dropUp ? 'bottom-full mb-2' : 'top-full mt-2'} ${align === 'left' ? 'left-0' : 'right-0'} bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden z-50`}>
            {locales.map((locale) => (
              <button
                key={locale}
                onClick={() => handleLocaleChange(locale)}
                className={`w-full flex items-center justify-center px-3 py-2 hover:bg-purple-50 transition-colors ${
                  currentLocale === locale ? 'bg-purple-100' : ''
                }`}
              >
                <span className="text-sm font-medium whitespace-nowrap">{localeNames[locale]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (variant === 'auth') {
    return (
      <div ref={dropdownRef} className={`relative ${className}`}>
        <button
          onClick={toggle}
        {...triggerProps}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/90 text-gray-800 md:bg-gray-100 md:text-gray-600 hover:bg-white md:hover:bg-gray-200 transition-colors text-sm font-semibold shadow-sm${pendingClass}`}
          aria-label="Change language"
        >
          <Globe className="h-4 w-4" aria-hidden />
          <span>{currentLocale === 'kz' ? 'KZ' : currentLocale.toUpperCase()}</span>
        </button>

        {isOpen && (
          <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden z-50 min-w-[160px]">
            {locales.map((locale) => (
              <button
                key={locale}
                onClick={() => handleLocaleChange(locale)}
                className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-purple-50 transition-colors ${
                  currentLocale === locale ? 'bg-purple-100 text-purple-700' : 'text-gray-700'
                }`}
              >
                <span className="font-medium">{localeNames[locale]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div ref={dropdownRef} className={`relative ${className}`}>
      <button
        onClick={toggle}
        {...triggerProps}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 transition-colors text-white${pendingClass}`}
        aria-label="Change language"
      >
        <Globe className="h-4 w-4" aria-hidden />
        <span className="font-medium">{currentName}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-2 bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden z-50 min-w-[160px]">
          {locales.map((locale) => (
            <button
              key={locale}
              onClick={() => handleLocaleChange(locale)}
              className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-purple-50 transition-colors ${
                currentLocale === locale ? 'bg-purple-100 text-purple-700' : 'text-gray-700'
              }`}
            >
              <span className="font-medium">{localeNames[locale]}</span>
              {currentLocale === locale && (
                <Check className="w-4 h-4 ml-auto text-purple-600" aria-hidden />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
