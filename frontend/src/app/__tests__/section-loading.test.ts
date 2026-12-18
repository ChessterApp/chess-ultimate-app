import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'

/**
 * Every signed-in section shows a content-area skeleton on navigation instead
 * of freezing on the previous page while the server renders.
 */
const APP = resolve(__dirname, '..')

const SECTIONS = [
  'play', 'coach', 'games', 'editor', 'leaderboard', 'tournaments',
  'learn/[courseSlug]', 'learn/[courseSlug]/[lessonSlug]',
  'shop', 'coins', 'companion', 'cup', 'legion', 'avatar', 'review', 'opponent',
  'dashboard', 'learn', 'puzzle', 'profile', 'settings', 'database', 'game', 'position', 'cards',
]

// Layouts with a server guard: a same-segment loading.tsx can't cover them, so
// the guard must run inside SuspendedGuard rather than block the layout.
const GUARDED = ['play', 'coach', 'games/(gated)', 'editor', 'database', 'learn/[courseSlug]']

describe('section loading states', () => {
  it.each(SECTIONS)('%s has a loading.tsx', (section) => {
    expect(existsSync(join(APP, section, 'loading.tsx'))).toBe(true)
  })

  it.each(GUARDED)('%s layout does not block navigation on its guard', (section) => {
    const src = readFileSync(join(APP, section, 'layout.tsx'), 'utf-8')
    expect(src).toContain('<SuspendedGuard')
    expect(src).not.toMatch(/export default async function/)
  })

  it('new skeletons use the shared content-area skeleton, not a full-screen spinner', () => {
    for (const section of SECTIONS.slice(0, 16)) {
      const src = readFileSync(join(APP, section, 'loading.tsx'), 'utf-8')
      expect(src).toContain('SectionSkeleton')
      expect(src).not.toMatch(/LoadingScreen|PageSkeleton|fixed inset-0/)
    }
  })
})
