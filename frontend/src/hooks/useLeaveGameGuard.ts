'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Guards leaving an in-progress game. While `active`:
 * - `beforeunload` asks the browser to confirm a refresh / tab close / leaving
 *   the site.
 * - Clicks on same-origin in-app links are held and surface the confirm
 *   dialog; Leave replays the click so the link's own (client) navigation runs.
 * - `guard(action)` wraps any other exit (the page's back arrow, popstate).
 * `bypass()` lets the next exit through unasked (used once Leave is chosen).
 */
export function useLeaveGameGuard(active: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null)
  const activeRef = useRef(active)
  const bypassRef = useRef(false)
  useEffect(() => {
    activeRef.current = active
    if (!active) bypassRef.current = false
  }, [active])

  const shouldAsk = () => activeRef.current && !bypassRef.current

  const guard = useCallback((action: () => void) => {
    if (shouldAsk()) setPending(() => action)
    else action()
  }, [])

  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypassRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    const onClick = (e: MouseEvent) => {
      if (!shouldAsk() || e.defaultPrevented || e.button !== 0) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      // Capture phase on window: runs before React's root listener, so the
      // Link never starts its navigation.
      e.preventDefault()
      e.stopPropagation()
      setPending(() => () => anchor.click())
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('click', onClick, true)
    }
  }, [active])

  const leave = () => {
    const action = pending
    setPending(null)
    bypassRef.current = true
    action?.()
  }

  const stay = () => setPending(null)

  return { asking: pending !== null, guard, leave, stay, shouldAsk }
}
