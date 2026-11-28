"use client"

import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { useEffect, useRef } from "react"

export const ENTER_FADE_MS = 120

/**
 * Enter-only fade on route change. The new page renders in the same frame as
 * the navigation — the fade runs on the already-visible content, it never
 * holds the page back (no exit animation, no remount, no framer-motion).
 */
export default function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const ref = useRef<HTMLDivElement>(null)
  const isFirst = useRef(true)

  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false
      return
    }
    const el = ref.current
    if (!el?.animate) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: ENTER_FADE_MS, easing: "ease-out" })
  }, [pathname])

  return <div ref={ref}>{children}</div>
}
