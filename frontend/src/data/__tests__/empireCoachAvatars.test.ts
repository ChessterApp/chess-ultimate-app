/**
 * @vitest-environment node
 *
 * Coach avatar files must be real square crops that fill the round avatar
 * window, not a portrait padded with a blurred copy of itself.
 */
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import sharp from 'sharp';
import { EMPIRE_COACHES } from '@/data/empireCoaches';

const PUBLIC_DIR = path.resolve(__dirname, '../../../public');

/** Mean absolute neighbour difference over a vertical strip of a greyscale image. */
function stripDetail(data: Buffer, width: number, height: number, x0: number, x1: number): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = x0; x < x1 - 1; x++) {
      const i = y * width + x;
      sum += Math.abs(data[i] - data[i + 1]);
      if (y < height - 1) sum += Math.abs(data[i] - data[i + width]);
      n++;
    }
  }
  return sum / n;
}

describe('Empire coach avatar files', () => {
  const coachesWithPhotos = EMPIRE_COACHES.filter((c) => c.avatar);

  it('covers every coach with a photo', () => {
    expect(coachesWithPhotos.length).toBe(12);
  });

  it.each(coachesWithPhotos.map((c) => [c.id, c.avatar!]))(
    '%s avatar is square with sharp edges (no blurred padding)',
    async (_id, avatar) => {
      const file = path.join(PUBLIC_DIR, avatar.split('?')[0]); // drop the ?v= cache-buster
      const { width, height } = await sharp(file).metadata();
      expect(width).toBe(height);

      const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
      const side = Math.round(info.width * 0.15);
      const center = stripDetail(data, info.width, info.height, side * 3, info.width - side * 3);
      const left = stripDetail(data, info.width, info.height, 0, side);
      const right = stripDetail(data, info.width, info.height, info.width - side, info.width);
      // Blurred padding has a fraction of the photo's detail; real photo edges don't.
      expect(left / center).toBeGreaterThan(0.35);
      expect(right / center).toBeGreaterThan(0.35);
    },
  );
});
