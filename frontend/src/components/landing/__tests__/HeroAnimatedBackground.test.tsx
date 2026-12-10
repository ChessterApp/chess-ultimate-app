/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { HeroAnimatedBackground } from '../HeroAnimatedBackground'

describe('HeroAnimatedBackground', () => {
  it('renders the two floating chess pieces and no blurred gradient blobs', () => {
    const { container } = render(<HeroAnimatedBackground />)
    const root = container.firstElementChild as HTMLElement

    expect(root.className).toContain('pointer-events-none')
    expect(root.className).toContain('hidden')
    expect(root.className).toContain('lg:block')
    expect(root.textContent).toBe('♞♛')
    expect(container.querySelector('[class*="blur-"]')).toBeNull()
  })
})
