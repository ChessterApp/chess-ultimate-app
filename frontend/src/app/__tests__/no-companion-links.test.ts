import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// /companion 404s while COMPANION_ENABLED is off (companion is deferred). No
// link, nav entry or route list outside the companion feature itself may point
// there unless the reference sits behind that flag.
const SRC = path.resolve(__dirname, '../..');
const OWN = [path.join(SRC, 'app/companion'), path.join(SRC, 'app/api/gamification/companion')];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || OWN.includes(p) ? [] : sourceFiles(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('no in-app route to /companion while the flag is off', () => {
  it('every "/companion" reference is gated by COMPANION_ENABLED', () => {
    const ungated: string[] = [];
    for (const file of sourceFiles(SRC)) {
      fs.readFileSync(file, 'utf-8').split('\n').forEach((line, i) => {
        if (/['"`]\/companion\b/.test(line) && !line.includes('COMPANION_ENABLED')) {
          ungated.push(`${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(ungated).toEqual([]);
  });
});
