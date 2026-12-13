/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StreakBanner, StreakMini } from '../StreakBanner'
import { computeWeekDots } from '@/lib/gamification/derived'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

const classesOf = (container: HTMLElement) =>
  [container, ...container.querySelectorAll<HTMLElement>('*')].map((el) => el.getAttribute('class') ?? '').join(' ')

describe('StreakBanner', () => {
  it.each(['days', 'weeks'] as const)('is a neutral card with a Flame icon, not an orange gradient (%s)', (unit) => {
    const { container } = render(<StreakBanner streakDays={4} unit={unit} />)
    const card = container.firstElementChild as HTMLElement

    expect(card.className).toContain('bg-white')
    expect(card.className).toContain('rounded-card')
    expect(container.querySelector('svg.lucide-flame')).not.toBeNull()
    expect(container.textContent).not.toContain('🔥')
    expect(classesOf(container)).not.toMatch(/gradient|orange|amber/)
  })

  it('renders no day dots unless weekDots are given (chesster.io)', () => {
    render(<StreakBanner streakDays={2} />)
    expect(screen.queryByTestId('streak-week-dots')).toBeNull()
  })

  it('renders this week as Mon–Sun day dots with done / today / future / missed states', () => {
    // Thursday; lessons on Tuesday and Thursday.
    const weekDots = computeWeekDots(['2026-12-08', '2026-12-10'], new Date('2026-12-10T12:00:00Z'))
    render(<StreakBanner streakDays={1} weekDots={weekDots} />)
    const items = [...screen.getByTestId('streak-week-dots').querySelectorAll('li')]
    expect(items.map((li) => li.textContent?.replace(/[✓–]/, ''))).toEqual(
      ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => `weekdays.${d}`),
    )
    expect(items.map((li) => li.dataset.ceDay)).toEqual(['missed', 'done', 'missed', 'done', 'future', 'future', 'future'])
    expect(items.filter((li) => li.getAttribute('aria-current') === 'date')).toEqual([items[3]])
  })

  it('shows today as "today" until a lesson is done', () => {
    const weekDots = computeWeekDots([], new Date('2026-12-07T08:00:00Z'))
    render(<StreakBanner streakDays={0} weekDots={weekDots} />)
    const items = [...screen.getByTestId('streak-week-dots').querySelectorAll('li')]
    expect(items[0].dataset.ceDay).toBe('today')
  })

  it('greys the flame out when there is no streak', () => {
    const { container } = render(<StreakBanner streakDays={0} />)
    const flame = container.querySelector('svg.lucide-flame')!.parentElement!
    expect(flame.className).toContain('text-gray-400')
    expect(screen.getByText(/0 dayStreak/)).toBeTruthy()
  })
})

describe('StreakMini', () => {
  it('uses the purple accent while a streak is active', () => {
    const { container } = render(<StreakMini streakDays={3} />)
    expect((container.firstElementChild as HTMLElement).className).toContain('text-brand-600')
    expect(container.querySelector('svg.lucide-flame')).not.toBeNull()
  })
})
