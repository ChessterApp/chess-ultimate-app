import { describe, expect, it } from 'vitest';
import { parseDeviceInfo, sanitizeDeviceInfo } from '@/lib/beta-feedback';

describe('parseDeviceInfo', () => {
  it('reads Android version and model from a full UA', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A.220624.014; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
    expect(parseDeviceInfo(ua)).toMatchObject({ androidVersion: '13', deviceModel: 'SM-A536B' });
  });

  it('skips the reduced-UA "K" model and reads the app version', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 Chesster/1.4.0';
    const info = parseDeviceInfo(ua);
    expect(info).toMatchObject({ androidVersion: '10', appVersion: '1.4.0' });
    expect(info.deviceModel).toBeUndefined();
  });

  it('prefers the app_version query param and handles desktop UAs', () => {
    const info = parseDeviceInfo('Mozilla/5.0 (X11; Linux x86_64)', '?app_version=2.0.1');
    expect(info).toEqual({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', appVersion: '2.0.1' });
  });
});

describe('sanitizeDeviceInfo', () => {
  it('keeps known string fields only, truncated', () => {
    expect(sanitizeDeviceInfo({ screen: '1080x2400', evil: 'x', deviceModel: 5, userAgent: 'u'.repeat(400) })).toEqual({
      screen: '1080x2400',
      userAgent: 'u'.repeat(300),
    });
    expect(sanitizeDeviceInfo(null)).toEqual({});
  });
});
