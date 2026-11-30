import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Long labels (e.g. Kazakh "Партиялар базасы") wrap onto two lines in the
 * ~78px tabs. They must stay centred, keep icons on one row, and not touch
 * neighbouring labels.
 */
const src = readFileSync(join(__dirname, '..', 'BottomNavigation.tsx'), 'utf8');

describe('BottomNavigation label layout', () => {
  it('centres every tab label, including wrapped ones', () => {
    const labels = src.match(/<span className=\{?[`"]text-xs[^>]*>/g) ?? [];
    expect(labels).toHaveLength(2); // normal + locked tab
    labels.forEach(l => {
      expect(l).toContain('text-center');
      expect(l).toContain('leading-tight');
    });
  });

  it('top-aligns icons and pads tabs so labels cannot collide', () => {
    const tabs = src.match(/flex flex-col items-center [^"`$]*/g) ?? [];
    expect(tabs).toHaveLength(2);
    tabs.forEach(c => {
      expect(c).toContain('justify-start');
      expect(c).toContain('min-w-0');
      expect(c).toContain('px-1');
      expect(c).not.toContain('justify-center');
    });
  });
});
