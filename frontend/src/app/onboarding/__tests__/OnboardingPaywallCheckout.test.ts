/**
 * The onboarding paywall (StepPaywall) is a page-local component, so this
 * guards its wiring at the source level: it must check out through the shared
 * `startPlanCheckout` (WhatsApp by default, tested in lib/__tests__) and never
 * call the Whop checkout route itself.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

const source = readFileSync(path.resolve(__dirname, '../page.tsx'), 'utf8');

describe('onboarding paywall checkout wiring', () => {
  it('never calls the Whop checkout route directly', () => {
    expect(source).not.toContain('/api/whop/checkout');
    expect(source).not.toContain('whop.com');
  });

  it('subscribes through startPlanCheckout with the selected plan and its quoted price', () => {
    expect(source).toContain('import { startPlanCheckout } from "@/lib/plan-checkout"');
    expect(source).toContain('startPlanCheckout(selected, tAccess(`planPrice.${selected}`))');
  });
});
