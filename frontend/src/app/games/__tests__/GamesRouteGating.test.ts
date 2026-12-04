/**
 * The wheel sits outside the `(gated)` route group, so paused / expired
 * chess-empire members (blocked by requireAccess('/games')) can still open it.
 * The hub, puzzle rush and tug-of-war stay behind the access check.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const gamesDir = path.resolve(__dirname, '..');

describe('/games route gating', () => {
  it('has no access-checking layout above the wheel', () => {
    expect(fs.existsSync(path.join(gamesDir, 'layout.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(gamesDir, 'wheel', 'layout.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(gamesDir, 'wheel', 'page.tsx'))).toBe(true);
  });

  it('keeps the hub, puzzle rush and tug-of-war behind requireAccess', () => {
    const layout = fs.readFileSync(path.join(gamesDir, '(gated)', 'layout.tsx'), 'utf8');
    expect(layout).toContain("requireAccess('/games')");
    for (const route of ['page.tsx', 'puzzlerush/page.tsx', 'tug-of-war/page.tsx']) {
      expect(fs.existsSync(path.join(gamesDir, '(gated)', route))).toBe(true);
    }
  });
});
