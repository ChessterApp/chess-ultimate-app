import { describe, it, expect } from 'vitest';
import en from '../../messages/en.json';
import ru from '../../messages/ru.json';
import kz from '../../messages/kz.json';

const LOCALES: Record<string, unknown> = { en, ru, kz };

/** Flattens a messages tree into `a.b.c` → value. */
function flatten(node: unknown, prefix = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.set(prefix, node);
  }
  return out;
}

const flat = Object.fromEntries(Object.entries(LOCALES).map(([l, m]) => [l, flatten(m)]));

describe('messages parity (en/ru/kz)', () => {
  for (const [locale, keys] of Object.entries(flat)) {
    for (const [other, otherKeys] of Object.entries(flat)) {
      if (other === locale) continue;
      it(`every ${locale} key exists in ${other}`, () => {
        const missing = [...keys.keys()].filter((k) => !otherKeys.has(k));
        expect(missing).toEqual([]);
      });
    }

    it(`${locale} has no empty strings`, () => {
      const empty = [...keys].filter(([, v]) => v === '').map(([k]) => k);
      expect(empty).toEqual([]);
    });
  }
});
