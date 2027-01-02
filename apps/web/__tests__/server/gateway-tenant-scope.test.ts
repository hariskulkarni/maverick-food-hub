/** Online money goes to the restaurant's own gateway or its parent's, never to an unrelated restaurant's. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ prisma: { restaurant: { findUnique: vi.fn() }, integrationCredential: { findUnique: vi.fn() } } }));
vi.mock('@/server/db', () => db);
vi.mock('@/server/payments/mode', () => ({ inTestMode: async () => false }));
vi.mock('@/server/crypto', () => ({ decryptJSON: (s: string) => JSON.parse(s), encryptJSON: (o: unknown) => JSON.stringify(o) }));
vi.mock('@/server/cache', () => ({
  wrap: async (_k: unknown, _o: unknown, fn: () => Promise<unknown>) => fn(),
  invalidateTag: vi.fn(),
  keys: { integrationConfig: (r: string, p: string) => `${r}:${p}` },
}));

import { checkoutGateway, paymentProvider, resolveGatewayKey } from '@/server/payments';

const parents: Record<string, string | null> = { group: null, outlet: 'group', outsider: null, 'outsider-branch': 'outsider' };

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  for (const k of ['DEMO_MODE', 'PAYMENT_PROVIDER', 'RAZORPAY_NEW_PAYMENTS_DISABLED']) vi.stubEnv(k, '');
  db.prisma.restaurant.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({ parentId: parents[where.id] ?? null }));
  // Only `group` has connected a gateway.
  db.prisma.integrationCredential.findUnique.mockImplementation(async ({ where }: { where: { restaurantId_provider: { restaurantId: string; provider: string } } }) => {
    const { restaurantId, provider } = where.restaurantId_provider;
    return restaurantId === 'group' && provider === 'RAZORPAY'
      ? { status: 'CONNECTED', configEncrypted: JSON.stringify({ keyId: 'rzp_live_FAKE', keySecret: 'fake', webhookSecret: 'fake' }) }
      : null;
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('gateway tenant scope', () => {
  it("an outlet uses its own group's gateway", async () => {
    expect(await checkoutGateway('outlet')).toBe('RAZORPAY');
    expect((await paymentProvider('outlet')).credentialOwnerId).toBe('group');
  });
  describe('PhonePe and Razorpay both connected', () => {
    const rzpKeys = { keyId: 'rzp_live_FAKE', keySecret: 'fake', webhookSecret: 'fake' };
    const connect = (rows: Record<string, object>) =>
      db.prisma.integrationCredential.findUnique.mockImplementation(async ({ where }: { where: { restaurantId_provider: { restaurantId: string; provider: string } } }) => {
        const c = rows[`${where.restaurantId_provider.restaurantId}:${where.restaurantId_provider.provider}`];
        return c ? { status: 'CONNECTED', configEncrypted: JSON.stringify(c) } : null;
      });
    const phonePe = { clientId: 'A', clientSecret: 'B', env: 'PRODUCTION' };

    it('uses Razorpay', async () => {
      connect({ 'group:PHONEPE': phonePe, 'group:RAZORPAY': rzpKeys });
      expect(await checkoutGateway('group')).toBe('RAZORPAY');
      expect((await paymentProvider('outlet')).name).toBe('razorpay');
    });
    it('keeps PhonePe while Razorpay cannot take payments', async () => {
      connect({ 'group:PHONEPE': phonePe, 'group:RAZORPAY': { ...rzpKeys, webhookSecret: '' } });
      expect(await checkoutGateway('group')).toBe('PHONEPE');
    });
    it("keeps an outlet's own PhonePe over its parent's Razorpay", async () => {
      connect({ 'outlet:PHONEPE': phonePe, 'group:RAZORPAY': rzpKeys });
      expect(await resolveGatewayKey('outlet')).toBe('PHONEPE');
    });
    it('PhonePe alone is used as before', async () => {
      connect({ 'group:PHONEPE': phonePe });
      expect(await checkoutGateway('outlet')).toBe('PHONEPE');
    });
  });
  it.each(['outsider', 'outsider-branch'])('%s has no online payment until it connects its own', async (id) => {
    expect(await checkoutGateway(id)).toBeNull();
    await expect(paymentProvider(id)).rejects.toThrow(/No payment gateway/);
    const asked = db.prisma.integrationCredential.findUnique.mock.calls.map(([a]) => a.where.restaurantId_provider.restaurantId);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain('group');
  });
  it('platform keys in the environment serve only the group that owns them', async () => {
    db.prisma.integrationCredential.findUnique.mockResolvedValue(null);
    vi.stubEnv('PAYMENT_PROVIDER', 'razorpay');
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_FAKE');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'fake');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'fake');
    vi.stubEnv('PLATFORM_GATEWAY_GROUP_ID', 'group');
    expect(await checkoutGateway('outlet')).toBe('RAZORPAY');
    expect(await checkoutGateway('outsider-branch')).toBeNull();
    vi.stubEnv('PLATFORM_GATEWAY_GROUP_ID', '');
    expect(await checkoutGateway('outlet')).toBeNull();
  });
});
