import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  checkoutMode,
  planKeyForWhopPlanId,
  planWhatsAppLink,
  schoolWhatsAppLink,
  subscriptionMessage,
} from '../whatsapp-contact';

afterEach(() => vi.unstubAllEnvs());

describe('whatsapp-contact', () => {
  it('defaults to WhatsApp mode with no env var set', () => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', undefined);
    expect(checkoutMode()).toBe('whatsapp');
  });

  it('NEXT_PUBLIC_CHECKOUT_MODE=whop restores Whop mode', () => {
    vi.stubEnv('NEXT_PUBLIC_CHECKOUT_MODE', 'whop');
    expect(checkoutMode()).toBe('whop');
  });

  it('builds the Russian subscription message with or without a plan', () => {
    expect(subscriptionMessage('yearly')).toBe('Здравствуйте! Хочу оформить подписку Chesster (план: Год).');
    expect(subscriptionMessage()).toBe('Здравствуйте! Хочу оформить подписку Chesster.');
  });

  it('quotes the plan price when given, on both hosts', () => {
    expect(subscriptionMessage('monthly', 'chesster.io', '$19')).toBe(
      'Здравствуйте! Хочу оформить подписку Chesster (план: Месяц, $19).',
    );
    expect(subscriptionMessage('monthly', 'chess-empire.chesster.io', '9\u00a0800\u00a0₸')).toBe(
      'Здравствуйте! Хочу оформить подписку Chess Empire (план: Месяц, 9\u00a0800\u00a0₸).',
    );
    expect(subscriptionMessage(undefined, 'chesster.io', '$19')).toBe('Здравствуйте! Хочу оформить подписку Chesster.');
    expect(planWhatsAppLink('yearly', 'chesster.io', '$199')).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chesster (план: Год, $199).')}`,
    );
  });

  it('names Chess Empire on the Chess Empire host and its staging alias', () => {
    for (const host of ['chess-empire.chesster.io', 'staging-ce.chesster.io', 'Chess-Empire.chesster.io:443']) {
      expect(subscriptionMessage('yearly', host)).toBe('Здравствуйте! Хочу оформить подписку Chess Empire (план: Год).');
      expect(subscriptionMessage('weekly', host)).toBe('Здравствуйте! Хочу оформить подписку Chess Empire (план: Неделя).');
      expect(subscriptionMessage(undefined, host)).toBe('Здравствуйте! Хочу оформить подписку Chess Empire.');
    }
    expect(planWhatsAppLink('monthly', 'chess-empire.chesster.io')).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chess Empire (план: Месяц).')}`,
    );
  });

  it('keeps Chesster on the apex, localhost, other tenants and no host', () => {
    for (const host of ['chesster.io', 'www.chesster.io', 'staging.chesster.io', 'localhost:3000', 'other-school.chesster.io', 'example.com', '', null, undefined]) {
      expect(subscriptionMessage('yearly', host)).toBe('Здравствуйте! Хочу оформить подписку Chesster (план: Год).');
      expect(subscriptionMessage(undefined, host)).toBe('Здравствуйте! Хочу оформить подписку Chesster.');
    }
  });

  it('builds url-encoded wa.me links', () => {
    expect(planWhatsAppLink('monthly')).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу оформить подписку Chesster (план: Месяц).')}`,
    );
    expect(schoolWhatsAppLink()).toBe(
      `https://wa.me/77077872210?text=${encodeURIComponent('Здравствуйте! Хочу подключить школу к Chesster.')}`,
    );
  });

  it('maps Whop plan ids back to plan keys', () => {
    vi.stubEnv('NEXT_PUBLIC_WHOP_WEEKLY_PLAN', 'plan_w');
    vi.stubEnv('NEXT_PUBLIC_WHOP_YEARLY_PLAN', 'plan_y');
    expect(planKeyForWhopPlanId('plan_w')).toBe('weekly');
    expect(planKeyForWhopPlanId('plan_y')).toBe('yearly');
    expect(planKeyForWhopPlanId('plan_x')).toBeUndefined();
    expect(planKeyForWhopPlanId(undefined)).toBeUndefined();
  });
});
