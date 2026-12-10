import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Most of the app is read in Russian/Kazakh. A next/font Google font loaded
// without the Cyrillic subset (or one that has no Cyrillic at all) drops those
// headings to the browser's serif fallback. Scan every next/font/google call.
const SRC = path.resolve(__dirname, '../..');
const FONT_DATA = JSON.parse(
  fs.readFileSync(
    require.resolve('next/dist/compiled/@next/font/dist/google/font-data.json'),
    'utf-8',
  ),
) as Record<string, { subsets: string[] }>;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sourceFiles(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

interface FontCall { file: string; loader: string; subsets: string[] }

function fontCalls(): FontCall[] {
  const calls: FontCall[] = [];
  for (const file of sourceFiles(SRC)) {
    const src = fs.readFileSync(file, 'utf-8');
    const imp = src.match(/import\s*{([^}]+)}\s*from\s*['"]next\/font\/google['"]/);
    if (!imp) continue;
    for (const loader of imp[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const call = new RegExp(`\\b${loader}\\(\\{([\\s\\S]*?)\\}\\)`, 'g');
      let m: RegExpExecArray | null;
      let found = false;
      while ((m = call.exec(src))) {
        found = true;
        const subsets = m[1].match(/subsets:\s*\[([^\]]*)\]/)?.[1] ?? '';
        calls.push({
          file: path.relative(SRC, file),
          loader,
          subsets: [...subsets.matchAll(/['"]([\w-]+)['"]/g)].map((s) => s[1]),
        });
      }
      expect(found, `${loader} imported but never called in ${file}`).toBe(true);
    }
  }
  return calls;
}

describe('next/font Google fonts carry Cyrillic', () => {
  const calls = fontCalls();

  it('finds the app fonts', () => {
    const loaders = calls.map((c) => c.loader);
    for (const expected of ['Geist', 'Geist_Mono', 'Rubik', 'Nunito']) {
      expect(loaders).toContain(expected);
    }
  });

  it.each(calls.map((c) => [`${c.loader} (${c.file})`, c] as const))(
    '%s requests the cyrillic subset and the font has it',
    (_, call) => {
      expect(call.subsets).toContain('cyrillic');
      const family = call.loader.replace(/_/g, ' ');
      expect(FONT_DATA[family]?.subsets ?? []).toContain('cyrillic');
    },
  );
});
