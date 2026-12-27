import { describe, it, expect } from 'vitest';
import { PROVIDERS, PROVIDER_LIST } from '@/server/integrations/providers';

describe('integration provider registry — OTP (2Factor)', () => {
  it('registers TWOFACTOR with an apiKey secret field', () => {
    expect(PROVIDERS.TWOFACTOR).toBeTruthy();
    expect(PROVIDERS.TWOFACTOR.title.toLowerCase()).toContain('otp');
    const apiKey = PROVIDERS.TWOFACTOR.fields.find((f) => f.key === 'apiKey');
    expect(apiKey?.secret).toBe(true);
    expect(apiKey?.required).toBe(true);
  });

  it('lists 2Factor in the provider catalog (so it shows in the CMS/settings)', () => {
    expect(PROVIDER_LIST.some((p) => p.key === 'TWOFACTOR')).toBe(true);
  });

  it('Razorpay webhook secret field guides on URL + refund events', () => {
    const ws = PROVIDERS.RAZORPAY.fields.find((f) => f.key === 'webhookSecret');
    expect(ws?.secret).toBe(true);
    expect((ws?.hint ?? '').toLowerCase()).toContain('refund.processed');
    expect((ws?.hint ?? '')).toContain('/api/payments/rzp/webhook/');
  });
});
