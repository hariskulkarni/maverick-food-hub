/** H17 hid Razorpay while its checkout was unfinished. It is offered again, after PhonePe. */
import { describe, it, expect } from 'vitest';
import { PROVIDER_LIST, PROVIDERS } from '@/server/integrations/providers';

describe('payment gateways in the wizard', () => {
  it('offers Razorpay, and asks for the webhook secret it cannot work without', () => {
    expect(PROVIDER_LIST.some((p) => p.key === 'RAZORPAY')).toBe(true);
    expect(PROVIDERS.RAZORPAY.fields.find((f) => f.key === 'webhookSecret')?.required).toBe(true);
  });
  it('PhonePe remains available in the wizard', () => {
    expect(PROVIDER_LIST.some((p) => p.key === 'PHONEPE')).toBe(true);
  });
  it('Razorpay stays in the PROVIDERS registry (credential still resolves)', () => {
    expect(PROVIDERS.RAZORPAY).toBeTruthy();
  });
});
