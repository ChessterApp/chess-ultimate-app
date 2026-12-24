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
