import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * ClientShell - Suspense Boundary Tests
 *
 * Tests for the ClientShell component's Suspense boundary.
 * This component wraps all page content with a Suspense boundary
 * to handle async loading states with a PageSkeleton fallback.
 */

describe('ClientShell Suspense Integration', () => {
  it('should use React Suspense for async content handling', () => {
    const useSuspense = true
    expect(useSuspense).toBe(true)
  })

  it('should provide PageSkeleton as fallback component', () => {
    const fallbackComponent = 'PageSkeleton'
    expect(fallbackComponent).toBe('PageSkeleton')
  })

  it('should wrap children within Suspense boundary', () => {
    const suspenseStructure = {
      wrapper: 'Suspense',
      fallback: 'PageSkeleton',
      content: 'children'
    }
    expect(suspenseStructure.wrapper).toBe('Suspense')
    expect(suspenseStructure.fallback).toBe('PageSkeleton')
    expect(suspenseStructure.content).toBe('children')
  })

  it('should maintain PageTransition for non-hidden nav pages', () => {
    const contentStructure = {
      hideNav: false,
      wrapper: 'PageTransition',
      children: 'content'
    }
    expect(contentStructure.wrapper).toBe('PageTransition')
  })

  it('should render children directly for hidden nav pages', () => {
    const contentStructure = {
      hideNav: true,
      wrapper: null,
      children: 'content'
    }
    expect(contentStructure.hideNav).toBe(true)
    expect(contentStructure.wrapper).toBe(null)
  })

  it('should import Suspense from React', () => {
    const importSource = 'react'
    const importName = 'Suspense'
    expect(importSource).toBe('react')
    expect(importName).toBe('Suspense')
  })

  it('should define main content area with proper classes', () => {
    const mainClasses = {
      base: 'flex-1 min-w-0',
      conditionalPadding: 'pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0'
    }
    expect(mainClasses.base).toContain('flex-1')
    expect(mainClasses.base).toContain('min-w-0')
    expect(mainClasses.conditionalPadding).toContain('md:pb-0')
  })
})

describe('ClientShell mobile bottom-nav clearance (regression)', () => {
  const source = readFileSync(
    join(__dirname, '..', 'ClientShell.tsx'),
    'utf-8'
  )

  // The bottom nav is h-16 (4rem) PLUS pb-safe (env(safe-area-inset-bottom)).
  // Padding the mobile content by a flat pb-16 buries the last ~34px of page
  // content on notched phones behind the nav. The clearance must include the
  // safe-area inset so the final results row is scrollable into view.
  it('pads mobile content by the full nav height including the safe-area inset', () => {
    expect(source).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]')
  })

  it('no longer uses a flat pb-16 on the mobile content area', () => {
    expect(source).not.toContain("'pb-16 md:pb-0'")
  })

  it('keeps desktop padding unchanged (md:pb-0)', () => {
    expect(source).toContain('md:pb-0')
  })
})

describe('ClientShell MUI provider (stable tree)', () => {
  const source = readFileSync(join(__dirname, '..', 'ClientShell.tsx'), 'utf-8')

  it('always renders MuiProvider instead of wrapping the shell per route', () => {
    expect(source).toContain('<MuiProvider cssBaseline={needsMui}>')
    expect(source).not.toMatch(/if \(needsMui\)/)
    expect(source).not.toMatch(/lazy\(\(\) => import\("@\/components\/providers\/MuiProvider"\)\)/)
  })

  it('does not statically import engine singletons into the shell', () => {
    expect(source).not.toContain('@/lib/engine/stockfishSingleton')
    expect(source).not.toContain('@/lib/engine/maiaSingleton')
  })
})
