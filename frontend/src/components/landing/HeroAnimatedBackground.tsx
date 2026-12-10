'use client'

/**
 * HeroAnimatedBackground - Client island for the hero's floating chess pieces (CSS animations)
 */
export function HeroAnimatedBackground() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none hidden lg:block">
      {/* Floating chess pieces */}
      <div
        className="absolute top-20 right-[15%] text-white/5 text-8xl"
        style={{ animation: 'bounce-slow 5s ease-in-out infinite' }}
      >
        ♞
      </div>
      <div
        className="absolute bottom-20 left-[10%] text-white/5 text-7xl"
        style={{ animation: 'bounce-slow 7s ease-in-out infinite 2s' }}
      >
        ♛
      </div>
    </div>
  )
}
