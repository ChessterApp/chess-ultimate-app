// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Snowfall, { isCrystal, layerCounts } from '../Snowfall';
import { XMAS_BURST_EVENT } from '@/lib/xmas';

let frames: Map<number, FrameRequestCallback>;
let nextId: number;
let ctx: { arc: ReturnType<typeof vi.fn>; drawImage: ReturnType<typeof vi.fn>; fillStyles: string[]; setTransform: ReturnType<typeof vi.fn> } & Record<string, unknown>;

function runFrame(t: number) {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach((cb) => cb(t));
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  frames = new Map();
  vi.spyOn(performance, 'now').mockReturnValue(0);
  nextId = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++nextId, cb);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const fillStyles: string[] = [];
  ctx = {
    fillStyles,
    arc: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    fill: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    set fillStyle(v: string) {
      fillStyles.push(v);
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
  window.innerWidth = 400;
  window.innerHeight = 800;
  setHidden(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Snowfall', () => {
  it('is a fixed, non-interactive overlay sized for devicePixelRatio', () => {
    render(<Snowfall tint="255,255,255" />);
    const canvas = screen.getByTestId('xmas-snow') as HTMLCanvasElement;
    expect(canvas.className).toContain('pointer-events-none');
    expect(canvas.className).toContain('fixed');
    expect(canvas.className).toContain('inset-0');
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect([canvas.width, canvas.height]).toEqual([800, 1600]);
    expect(ctx.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
  });

  it('draws the 50 Classic A flakes in the given tint each frame, every 5th as a crystal', () => {
    render(<Snowfall tint="246,240,230" />);
    runFrame(16);
    expect(ctx.arc).toHaveBeenCalledTimes(40);
    expect(ctx.drawImage).toHaveBeenCalledTimes(10);
    expect(ctx.fillStyles.every((s) => s.startsWith('rgba(246,240,230,'))).toBe(true);
  });

  it('marks every 5th flake as a crystal', () => {
    expect([0, 1, 2, 3, 4, 5, 9, 14].map(isCrystal)).toEqual([false, false, false, false, true, false, true, true]);
  });

  it('draws crystals at 5x the plain flake size', () => {
    render(<Snowfall tint="255,255,255" />);
    runFrame(16);
    const plain = ctx.arc.mock.calls.map((c) => c[2] as number);
    // drawImage(sprite, -s/2, -s/2, s, s): s scales with arm length; sprite is 152px for a 64px arm.
    const arms = ctx.drawImage.mock.calls.map((c) => ((c[3] as number) * 64) / 152);
    expect(Math.min(...plain)).toBeGreaterThanOrEqual(1.2);
    expect(Math.max(...plain)).toBeLessThanOrEqual(4);
    expect(Math.min(...arms)).toBeGreaterThanOrEqual(1.2 * 5 - 1e-9);
    expect(Math.max(...arms)).toBeLessThanOrEqual(4 * 5 + 1e-9);
  });

  it('resizes the canvas on window resize', () => {
    render(<Snowfall tint="255,255,255" />);
    window.innerWidth = 1000;
    window.dispatchEvent(new Event('resize'));
    expect((screen.getByTestId('xmas-snow') as HTMLCanvasElement).width).toBe(2000);
  });

  it('a burst adds 26 particles that fade out after 1.4s', () => {
    render(<Snowfall tint="255,255,255" />);
    runFrame(16);
    window.dispatchEvent(new CustomEvent(XMAS_BURST_EVENT, { detail: { x: 30, y: 30 } }));
    ctx.arc.mockClear();
    runFrame(32);
    expect(ctx.arc).toHaveBeenCalledTimes(40 + 26);
    for (let t = 82; t <= 1600; t += 50) runFrame(t);
    ctx.arc.mockClear();
    runFrame(1650);
    expect(ctx.arc).toHaveBeenCalledTimes(40);
  });

  it('keeps the phone flake density on iPad and desktop screens', () => {
    const density = (w: number, h: number) => layerCounts(w, h).reduce((a, b) => a + b, 0) / (w * h);
    const phone = density(400, 800);
    for (const [w, h] of [[390, 844], [820, 1180], [1024, 1366], [1366, 1024], [1440, 900], [1920, 1080]]) {
      expect(density(w, h) / phone).toBeGreaterThan(0.95);
      expect(density(w, h) / phone).toBeLessThan(1.05);
    }
  });

  it('caps the flake count on very large screens', () => {
    expect(layerCounts(7680, 4320)).toEqual([300, 200]);
  });

  it('adds flakes when the window grows and drops them when it shrinks', () => {
    render(<Snowfall tint="255,255,255" />);
    window.innerWidth = 800;
    window.dispatchEvent(new Event('resize'));
    ctx.arc.mockClear();
    runFrame(16);
    expect(ctx.arc).toHaveBeenCalledTimes(80);
    window.innerWidth = 400;
    window.dispatchEvent(new Event('resize'));
    ctx.arc.mockClear();
    runFrame(32);
    expect(ctx.arc).toHaveBeenCalledTimes(40);
  });

  it('pauses while the document is hidden and resumes when visible', () => {
    render(<Snowfall tint="255,255,255" />);
    expect(frames.size).toBe(1);
    setHidden(true);
    expect(frames.size).toBe(0);
    setHidden(false);
    expect(frames.size).toBe(1);
  });

  it('stops the loop and detaches listeners on unmount', () => {
    const { unmount } = render(<Snowfall tint="255,255,255" />);
    unmount();
    expect(frames.size).toBe(0);
    setHidden(false);
    window.dispatchEvent(new CustomEvent(XMAS_BURST_EVENT, { detail: { x: 0, y: 0 } }));
    expect(frames.size).toBe(0);
  });
});
