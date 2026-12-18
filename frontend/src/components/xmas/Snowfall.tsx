'use client';

import { useEffect, useRef } from 'react';
import { XMAS_BURST_EVENT, takePendingBurst } from '@/lib/xmas';

// "Classic A" from the approved mockup (.ralphy/xmas-snow-mockup.js).
const LAYERS = [
  { n: 30, r: [1.2, 2.4], v: [22, 38], a: 0.55 },
  { n: 20, r: [2.4, 4], v: [40, 65], a: 0.9 },
] as const;
const SWAY = 12;
const BURST_COUNT = 26;
const BURST_LIFE = 1.4;
const GRAVITY = 220;
const TAU = Math.PI * 2;
// LAYERS counts are for a phone-sized screen; bigger screens get more flakes so
// every device shows the same density (Alex: same speed and intensity everywhere).
const REF_AREA = 400 * 800;
const MAX_SCALE = 10;
// Every 5th flake is a big six-armed ❄️ crystal, 5x the size of a plain flake (Alex).
const CRYSTAL_EVERY = 5;
const CRYSTAL_SCALE = 5;
const CRYSTAL_SPIN = 0.35;
// The crystal is drawn once into a sprite at this arm length, then scaled per flake.
const SPRITE_ARM = 64;
const SPRITE_SIZE = SPRITE_ARM * 2 + 24;

type Flake = { layer: number; a: number; x: number; y: number; r: number; v: number; p: number; crystal: boolean; rot: number; spin: number };
type Particle = { x: number; y: number; vx: number; vy: number; r: number; life: number };

const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

/** Flakes per layer for a W×H screen, keeping the phone density. */
export function layerCounts(W: number, H: number): number[] {
  const scale = Math.min(MAX_SCALE, (W * H) / REF_AREA);
  return LAYERS.map((L) => Math.max(1, Math.round(L.n * scale)));
}

/** Whether the i-th flake of a layer is drawn as a big crystal. */
export const isCrystal = (i: number) => i % CRYSTAL_EVERY === CRYSTAL_EVERY - 1;

/** Six-armed ❄️ crystal with two pairs of side branches per arm, in the snow tint. */
function crystalSprite(tint: string): HTMLCanvasElement | null {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = SPRITE_SIZE;
  const c = sprite.getContext('2d');
  if (!c) return null;
  const R = SPRITE_ARM;
  c.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);
  c.strokeStyle = `rgb(${tint})`;
  c.lineWidth = R * 0.11;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.shadowColor = 'rgba(30,20,50,.55)';
  c.shadowBlur = 8;
  c.beginPath();
  for (let k = 0; k < 6; k++) {
    const t = (k * TAU) / 6 - Math.PI / 2;
    const ray = (d: number, a: number, len: number) => {
      const bx = Math.cos(t) * d;
      const by = Math.sin(t) * d;
      c.moveTo(bx, by);
      c.lineTo(bx + Math.cos(t + a) * len, by + Math.sin(t + a) * len);
    };
    ray(0, 0, R);
    for (const [d, len] of [[0.4, 0.3], [0.68, 0.22]]) {
      ray(R * d, 0.9, R * len);
      ray(R * d, -0.9, R * len);
    }
  }
  c.stroke();
  return sprite;
}

/** Full-screen snowfall canvas plus the logo snow burst. `tint` is an "r,g,b" string. */
export default function Snowfall({ tint }: { tint: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;

    let W = 0;
    let H = 0;
    let flakes: Flake[] = [];
    // Add or drop flakes per layer to keep the density after a resize/rotation.
    const fill = () => {
      layerCounts(W, H).forEach((want, layer) => {
        const L = LAYERS[layer];
        const have = flakes.filter((f) => f.layer === layer);
        if (have.length > want) {
          const drop = new Set(have.slice(want));
          flakes = flakes.filter((f) => !drop.has(f));
        }
        for (let i = have.length; i < want; i++) {
          const crystal = isCrystal(i);
          flakes.push({
            layer,
            a: L.a,
            x: Math.random() * W,
            y: Math.random() * H,
            r: between(L.r) * (crystal ? CRYSTAL_SCALE : 1),
            v: between(L.v),
            p: Math.random() * TAU,
            crystal,
            rot: Math.random() * TAU,
            spin: (Math.random() < 0.5 ? -1 : 1) * CRYSTAL_SPIN,
          });
        }
      });
    };
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      fill();
    };
    resize();
    const sprite = crystalSprite(tint);

    const burst: Particle[] = [];

    const onBurst = (e: Event) => {
      const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
      for (let i = 0; i < BURST_COUNT; i++) {
        const angle = Math.random() * TAU;
        const speed = 80 + Math.random() * 160;
        burst.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 60, r: 2 + Math.random() * 3, life: BURST_LIFE });
      }
    };

    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      g.clearRect(0, 0, W, H);
      g.shadowColor = 'rgba(30,20,50,.55)';
      g.shadowBlur = 4;
      for (const f of flakes) {
        f.p += dt * 1.1;
        f.y += f.v * dt;
        f.x += Math.sin(f.p) * SWAY * dt;
        const pad = f.r + 10;
        if (f.y > H + pad) {
          f.y = -pad;
          f.x = Math.random() * W;
        }
        if (f.crystal) {
          if (!sprite) continue;
          f.rot += f.spin * dt;
          const s = (f.r / SPRITE_ARM) * SPRITE_SIZE;
          g.save();
          g.globalAlpha = f.a;
          g.shadowBlur = 0; // the sprite already carries its shadow
          g.translate(f.x, f.y);
          g.rotate(f.rot);
          g.drawImage(sprite, -s / 2, -s / 2, s, s);
          g.restore();
          continue;
        }
        g.fillStyle = `rgba(${tint},${f.a})`;
        g.beginPath();
        g.arc(f.x, f.y, f.r, 0, TAU);
        g.fill();
      }
      for (let i = burst.length - 1; i >= 0; i--) {
        const b = burst[i];
        b.life -= dt;
        b.vy += GRAVITY * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.life <= 0) {
          burst.splice(i, 1);
          continue;
        }
        g.fillStyle = `rgba(${tint},${Math.min(1, b.life)})`;
        g.beginPath();
        g.arc(b.x, b.y, b.r, 0, TAU);
        g.fill();
      }
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    start();
    window.addEventListener('resize', resize);
    window.addEventListener(XMAS_BURST_EVENT, onBurst);
    const pending = takePendingBurst();
    if (pending) onBurst(new CustomEvent(XMAS_BURST_EVENT, { detail: pending }));
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      window.removeEventListener(XMAS_BURST_EVENT, onBurst);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tint]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="xmas-snow"
      className="pointer-events-none fixed inset-0 h-full w-full"
      style={{ zIndex: 2147483647 }}
    />
  );
}
