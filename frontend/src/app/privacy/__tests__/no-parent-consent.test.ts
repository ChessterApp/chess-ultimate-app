/**
 * Brand rule: no parent consent anywhere in Chesster. The privacy policy's
 * children section must describe the parent's account without consent wording.
 */
import { describe, it, expect } from 'vitest';

import en from '../../../../messages/en.json';
import ru from '../../../../messages/ru.json';
import kz from '../../../../messages/kz.json';

describe('privacy.children', () => {
  it.each([
    ['en', en.privacy.children.body, /consent/i],
    ['ru', ru.privacy.children.body, /согласи/i],
    ['kz', kz.privacy.children.body, /келісім/i],
  ])('%s has no parental-consent wording', (_locale, body, consentRe) => {
    expect(body).toBeTruthy();
    expect(body).not.toMatch(consentRe);
  });
});
