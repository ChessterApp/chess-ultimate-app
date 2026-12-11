'use client'

/**
 * Single-row segmented control — the one shared choice control for 2–5
 * mutually exclusive options (time control, colour, league filter…).
 *
 * ARIA radiogroup semantics: one tab stop (the checked segment), arrow keys
 * move + select with wrap-around, Home/End jump to the ends. Every segment is
 * at least 44px tall.
 */

import { useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  /** Accessible name when the visible label is abbreviated (e.g. "C" → "League C (under 1400)"). */
  ariaLabel?: string
}

interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  ariaLabel: string
  /** Stretch to the container width (spare space shared, labels never clipped) or hug the labels. */
  fullWidth?: boolean
  className?: string
  'data-testid'?: string
}

export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  fullWidth = true,
  className = '',
  'data-testid': testId,
}: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const checkedIndex = Math.max(0, options.findIndex((o) => o.value === value))

  const select = (index: number) => {
    const next = (index + options.length) % options.length
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (step !== undefined) select(index + step)
    else if (e.key === 'Home') select(0)
    else if (e.key === 'End') select(options.length - 1)
    else return
    e.preventDefault()
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`${fullWidth ? 'flex w-full' : 'inline-flex'} gap-1 rounded-control bg-gray-100 p-1 dark:bg-gray-800 ${className}`}
    >
      {options.map((o, i) => {
        const checked = i === checkedIndex
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={o.ariaLabel}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`${fullWidth ? 'flex-auto' : ''} min-h-[44px] whitespace-nowrap rounded-control px-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
              checked ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-gray-100' : 'text-gray-600 hover:text-gray-900 dark:text-gray-300'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
