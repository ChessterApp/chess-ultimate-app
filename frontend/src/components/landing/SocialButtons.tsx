'use client'

import { Instagram, Youtube } from 'lucide-react'

/**
 * SocialButtons - Client island for social media buttons in footer
 * Handles hover states for social media links
 */
export function SocialButtons() {
  return (
    <div className="flex gap-4">
      <button
        className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center hover:bg-gray-700 transition-colors"
        aria-label="Twitter/X"
      >
        <span>𝕏</span>
      </button>
      <button
        className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center hover:bg-gray-700 transition-colors"
        aria-label="Instagram"
      >
        <Instagram className="h-5 w-5" aria-hidden />
      </button>
      <button
        className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center hover:bg-gray-700 transition-colors"
        aria-label="YouTube"
      >
        <Youtube className="h-5 w-5" aria-hidden />
      </button>
    </div>
  )
}
