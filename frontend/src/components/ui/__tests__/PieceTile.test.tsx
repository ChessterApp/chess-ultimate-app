/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Gamepad2 } from 'lucide-react'
import { ChessPieceArt, PieceTile, type ChessPiece } from '../PieceTile'

const PIECES: ChessPiece[] = ['knight', 'king', 'rook', 'pawn']

describe('ChessPieceArt', () => {
  it.each(PIECES)('draws a decorative %s that is hidden from assistive tech', (piece) => {
    const { container } = render(<ChessPieceArt piece={piece} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('data-ce-piece')).toBe(piece)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.getAttribute('viewBox')).toBe('0 0 64 96')
    expect(svg.children.length).toBeGreaterThan(0)
  })

  it('draws a different shape for every piece', () => {
    const shapes = PIECES.map((piece) => render(<ChessPieceArt piece={piece} />).container.querySelector('svg')!.innerHTML)
    expect(new Set(shapes).size).toBe(PIECES.length)
  })
})

describe('PieceTile', () => {
  it('links to its destination with the label as its accessible name', () => {
    render(<PieceTile href="/games" label="Мини-игры" icon={Gamepad2} piece="knight" />)
    const link = screen.getByRole('link', { name: 'Мини-игры' })
    expect(link.getAttribute('href')).toBe('/games')
    expect(link.hasAttribute('data-ce-tile')).toBe(true)
    expect(link.getAttribute('data-testid')).toBe('ce-tile-knight')
  })

  it('puts the icon in a gold-ringed disc and the piece behind the label', () => {
    const { container } = render(<PieceTile href="/play" label="Игра с ботами" icon={Gamepad2} piece="pawn" />)
    const disc = container.querySelector('[data-ce-icon]')!
    expect(disc.querySelector('svg.lucide-gamepad-2')).not.toBeNull()

    const label = container.querySelector('[data-ce-tile-label]')!
    const piece = container.querySelector('[data-ce-piece="pawn"]')!
    expect(label.textContent).toBe('Игра с ботами')
    expect(label.getAttribute('class')).toMatch(/\brelative\b.*\bz-\[1\]/)
    expect(disc.getAttribute('class')).toMatch(/\bz-\[1\]/)
    // The piece is out of flow, never takes clicks, and has no z-index of its own.
    expect(piece.getAttribute('class')).toMatch(/\bpointer-events-none\b/)
    expect(piece.getAttribute('class')).toMatch(/\babsolute\b/)
    expect(piece.getAttribute('class')).not.toMatch(/\bz-/)
  })
})

describe('PieceTile gold light sweep', () => {
  it('draws a decorative sweep over the piece, under the label', () => {
    const { container } = render(<PieceTile href="/games" label="Мини-игры" icon={Gamepad2} piece="knight" />)
    const sweep = container.querySelector('[data-ce-tile-sweep]') as HTMLElement
    expect(sweep).not.toBeNull()
    expect(sweep.getAttribute('aria-hidden')).toBe('true')
    expect(sweep.getAttribute('class')).toMatch(/\bpointer-events-none\b/)
    expect(sweep.getAttribute('class')).not.toMatch(/\bz-/)
    // Drawn after the piece so the gold outline catches the light.
    const piece = container.querySelector('[data-ce-piece]')!
    expect(piece.compareDocumentPosition(sweep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([0, 1, 2, 3])('staggers tile %i so the tiles shine one at a time', (i) => {
    const { container } = render(<PieceTile href="/x" label="x" icon={Gamepad2} piece="rook" sweep={i} />)
    const sweep = container.querySelector('[data-ce-tile-sweep]') as HTMLElement
    expect(sweep.style.getPropertyValue('--ce-sweep-i')).toBe(String(i))
  })

  it('defaults to the first slot', () => {
    const { container } = render(<PieceTile href="/x" label="x" icon={Gamepad2} piece="pawn" />)
    const sweep = container.querySelector('[data-ce-tile-sweep]') as HTMLElement
    expect(sweep.style.getPropertyValue('--ce-sweep-i')).toBe('0')
  })
})
