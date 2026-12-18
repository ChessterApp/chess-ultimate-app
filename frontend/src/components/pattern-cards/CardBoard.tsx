import { fenSquares } from '@/components/coach/cards/MiniBoard';

const SQ = 45;
const M = 15;
const SIZE = SQ * 8 + M * 2;
const FILES = 'abcdefgh';

/** Centre of an algebraic square (white at the bottom), or null for a bad name. */
function centre(square: string): [number, number] | null {
  const f = FILES.indexOf(square[0]);
  const r = Number(square[1]);
  if (f < 0 || !(r >= 1 && r <= 8)) return null;
  return [M + SQ * f + SQ / 2, M + SQ * (8 - r) + SQ / 2];
}

/** Shaft + head polygon, proportioned like python-chess arrows (the print source). */
function Arrow({ from, to }: { from: string; to: string }) {
  const a = centre(from);
  const b = centre(to);
  if (!a || !b) return null;
  const [x1, y1] = a;
  const [x2, y2] = b;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
  const marker = 0.75 * SQ;
  const margin = 0.1 * SQ;
  const sx = x2 - ux * (marker + margin);
  const sy = y2 - uy * (marker + margin);
  const tx = x2 - ux * margin;
  const ty = y2 - uy * margin;
  const hw = marker / 2;
  return (
    <g data-testid="card-arrow">
      <line x1={x1} y1={y1} x2={sx} y2={sy} stroke="var(--arrow)" strokeWidth={SQ * 0.2} strokeLinecap="butt" />
      <polygon points={`${tx},${ty} ${sx + uy * hw},${sy - ux * hw} ${sx - uy * hw},${sy + ux * hw}`} fill="var(--arrow)" />
    </g>
  );
}

interface CardBoardProps {
  fen: string;
  arrows: [string, string][];
  marks: string[];
  label: string;
}

/** A static board drawn as SVG: squares, coordinates, pieces, arrows, framed squares. */
export default function CardBoard({ fen, arrows, marks, label }: CardBoardProps) {
  const squares = fenSquares(fen);
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label} data-testid="card-board">
      <rect width={SIZE} height={SIZE} fill="var(--back)" />
      {squares.map((piece, i) => {
        const file = i % 8;
        const rank = Math.floor(i / 8);
        const x = M + SQ * file;
        const y = M + SQ * rank;
        const dark = (file + rank) % 2 === 1;
        const code = piece && `${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toUpperCase()}`;
        return (
          <g key={i}>
            <rect x={x} y={y} width={SQ} height={SQ} fill={dark ? 'var(--sq-dark)' : 'var(--sq-light)'} />
            {code && <image href={`/static/pieces/Cburnett/${code}.svg`} x={x} y={y} width={SQ} height={SQ} />}
          </g>
        );
      })}
      <g fill="var(--ink)" fontSize="10" fontFamily="var(--card-body)" textAnchor="middle" dominantBaseline="central">
        {[...FILES].map((f, i) => (
          <g key={f}>
            <text x={M + SQ * i + SQ / 2} y={M / 2}>{f}</text>
            <text x={M + SQ * i + SQ / 2} y={SIZE - M / 2}>{f}</text>
          </g>
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i}>
            <text x={M / 2} y={M + SQ * i + SQ / 2}>{8 - i}</text>
            <text x={SIZE - M / 2} y={M + SQ * i + SQ / 2}>{8 - i}</text>
          </g>
        ))}
      </g>
      {marks.map((s) => {
        const c = centre(s);
        return c ? (
          <rect key={s} data-testid="card-mark" x={c[0] - SQ / 2 + 2} y={c[1] - SQ / 2 + 2} width={SQ - 4} height={SQ - 4}
            fill="none" stroke="var(--ring)" strokeWidth={3.5} />
        ) : null;
      })}
      {arrows.map(([from, to]) => <Arrow key={`${from}${to}`} from={from} to={to} />)}
    </svg>
  );
}
