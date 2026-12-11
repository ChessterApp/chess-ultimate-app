import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// Screens get their back from the shared header (AppHeader). Hand-rolled
// "← Back to …" links must not come back. The admin consoles have their own shell.
const APP = join(__dirname, '..');
const SKIP = new Set(['__tests__', 'admin', 'super-admin']);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP.has(name) ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('no hand-rolled back links in src/app', () => {
  it('has no "← " or &larr; strings', () => {
    const hits = sources(APP).flatMap((file) =>
      readFileSync(file, 'utf-8')
        .split('\n')
        .map((line, i) => ({ line, at: `${relative(APP, file)}:${i + 1}` }))
        .filter(({ line }) => /←\s|&larr;/.test(line))
        .map(({ at, line }) => `${at}  ${line.trim()}`),
    );
    expect(hits).toEqual([]);
  });
});
