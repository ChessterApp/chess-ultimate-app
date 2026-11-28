import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

/**
 * Hot-path navigation uses <Link> (prefetched by Next) instead of
 * button + router.push, which only starts fetching on click.
 */
const APP = resolve(__dirname, '../..')
const read = (p: string) => readFileSync(join(APP, p), 'utf-8')

describe('profile navigation uses <Link>', () => {
  const src = read('profile/page.tsx')
  it.each(['/avatar', '/shop', '/legion', '/cup', '/settings', '/user-profile'])('%s', (href) => {
    expect(src).toContain(`href="${href}"`)
    expect(src).not.toContain(`router.push('${href}')`)
  })
})

describe('lesson back-to-course uses <Link>', () => {
  it('links to the course instead of pushing on click', () => {
    const src = read('learn/[courseSlug]/[lessonSlug]/page.tsx')
    expect(src).toContain('href={`/learn/${courseSlug}`}')
    expect(src).not.toContain('onClick={() => router.push(`/learn/${courseSlug}`)}')
  })
})
