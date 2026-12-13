import Link from 'next/link'
import type { ComponentType, CSSProperties, ReactNode } from 'react'

export type ChessPiece = 'knight' | 'king' | 'rook' | 'pawn'

// Outline pieces on a 64×96 box, base at the bottom. Colours (gold line, parchment fill) and the
// non-scaling stroke come from `[data-ce-piece]` in globals.css.
const PIECE_PATHS: Record<ChessPiece, ReactNode> = {
  knight: (
    <>
      <path d="M17 84C17 70 24 60 33 51c-1-3-4-4-8-3l-7 4c-4 2-8 1-10-2-1-3 0-7 3-12 4-8 9-14 15-18l5-10 3 9c11 3 20 11 25 21 6 12 7 27 6 44Z" />
      <path d="M39 22c6 7 11 18 12 32" />
      <circle cx="22" cy="30" r="2" />
      <rect x="11" y="84" width="46" height="9" rx="3" />
    </>
  ),
  king: (
    <>
      <path d="M32 3v13M26 9h12" />
      <circle cx="32" cy="22" r="5" />
      <path d="M32 33c-4-9-17-11-21-2-3 8 3 17 7 27h28c4-10 10-19 7-27-4-9-17-7-21 2Z" />
      <path d="M32 33v25" />
      <rect x="16" y="58" width="32" height="8" rx="2" />
      <path d="M13 66h38l4 9v18H9V75Z" />
    </>
  ),
  rook: (
    <>
      <path d="M12 8h9v7h6V8h10v7h6V8h9v16l-6 6H18l-6-6Z" />
      <path d="M18 30h28l2 40H16Z" />
      <path d="M12 70h40l4 9v14H8V79Z" />
    </>
  ),
  pawn: (
    <>
      <circle cx="32" cy="24" r="11" />
      <rect x="20" y="36" width="24" height="6" rx="3" />
      <path d="M25 42c0 15-6 25-13 33h40c-7-8-13-18-13-33" />
      <rect x="8" y="75" width="48" height="18" rx="4" />
    </>
  ),
}

/** Decorative outline chess piece (Chess Empire S2 tiles). Never focusable, never announced. */
export function ChessPieceArt({ piece, className }: { piece: ChessPiece; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 96"
      aria-hidden="true"
      focusable="false"
      data-ce-piece={piece}
      className={className}
    >
      {PIECE_PATHS[piece]}
    </svg>
  )
}

/**
 * Chess Empire quick-action tile: gold-ringed icon top-left, bold label bottom-left, a large
 * outline piece bleeding off the bottom-right corner behind the label. The label is kept clear of
 * the piece by `[data-ce-tile-label]`'s max-width (globals.css), so long RU/KZ labels wrap instead.
 * `sweep` (0-based position in the row) staggers the gold light sweep so the tiles shine one at a
 * time: knight → king → rook → pawn, then a long rest (`[data-ce-tile-sweep]`, globals.css).
 */
export function PieceTile({
  href,
  label,
  icon: Icon,
  piece,
  sweep = 0,
}: {
  href: string
  label: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  piece: ChessPiece
  sweep?: number
}) {
  return (
    <Link
      href={href}
      data-ce-tile
      data-testid={`ce-tile-${piece}`}
      className="relative flex flex-col justify-between overflow-hidden rounded-card p-4 text-left transition-transform active:scale-95"
    >
      <span data-ce-icon className="relative z-[1] grid h-12 w-12 place-items-center rounded-full">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <span data-ce-tile-label className="relative z-[1] text-[15px] font-bold leading-tight">
        {label}
      </span>
      <ChessPieceArt piece={piece} className="pointer-events-none absolute" />
      {/* Gold light sweep, drawn over the piece so the outline catches it. Decorative only. */}
      <span
        aria-hidden="true"
        data-ce-tile-sweep
        style={{ '--ce-sweep-i': sweep } as CSSProperties}
        className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2"
      />
    </Link>
  )
}
