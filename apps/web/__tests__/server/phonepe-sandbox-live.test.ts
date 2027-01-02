/** PhonePe practice credentials must never take a real order on the live site. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ saved: 'SANDBOX' }));
vi.mock('@/server/db', () => ({ prisma: {} as any }));
vi.mock('@/server/payments/mode', () => ({ inTestMode: async () => false }));
vi.mock('@/server/integrations', () => ({
  getConfigInherited: vi.fn(async (_id: string, provider: string) =>
    provider === 'PHONEPE' ? { config: { clientId: 'a', clientSecret: 'b', env: env.saved }, inherited: false, ownerRestaurantId: 'r1' } : null),
}));

import { paymentProvider, resolveGatewayKey } from '@/server/payments';
import { resolvePhonePeConfig } from '@/server/payments/phonepe';

beforeEach(() => {
  env.saved = 'SANDBOX';
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('DEMO_MODE', '');
  vi.stubEnv('PAYMENT_PROVIDER', '');
});
afterEach(() => vi.unstubAllEnvs());

it('the live site does not offer or use practice credentials', async () => {
  expect(await resolveGatewayKey('r1')).toBeNull();
  await expect(paymentProvider('r1')).rejects.toThrow(/gateway/i);
});

it('live credentials, and practice ones on the demo site, still work', async () => {
  env.saved = 'PRODUCTION';
  expect(await resolveGatewayKey('r1')).toBe('PHONEPE');
  env.saved = 'SANDBOX';
  vi.stubEnv('DEMO_MODE', 'true');
  expect(await resolveGatewayKey('r1')).toBe('PHONEPE');
});

it('an older practice payment can still be checked and refunded', async () => {
  expect((await resolvePhonePeConfig('r1'))?.env).toBe('SANDBOX');
});

it('the same for credentials in the server settings', async () => {
  vi.stubEnv('PAYMENT_PROVIDER', 'phonepe');
  vi.stubEnv('PHONEPE_CLIENT_ID', 'a');
  vi.stubEnv('PHONEPE_CLIENT_SECRET', 'b');
  vi.stubEnv('PHONEPE_ENV', 'SANDBOX');
  expect(await resolveGatewayKey(null)).toBeNull();
  vi.stubEnv('PHONEPE_ENV', 'PRODUCTION');
  expect(await resolveGatewayKey(null)).toBe('PHONEPE');
});
