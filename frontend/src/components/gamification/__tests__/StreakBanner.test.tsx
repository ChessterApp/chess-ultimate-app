/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StreakBanner, StreakMini } from '../StreakBanner'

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
    expect((container.firstElementChild as HTMLElement).className).toContain('text-purple-600')
    expect(container.querySelector('svg.lucide-flame')).not.toBeNull()
  })
})
