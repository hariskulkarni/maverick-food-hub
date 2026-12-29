/** Phone lookup, notification scoping, payment status access, workbook size cap, seed guard, readiness text. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { deflateRawSync } from 'node:zlib';

const h = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(async () => [{ email: 'root@example.com', phone: null }]) },
    notificationLog: { findMany: vi.fn(async (..._a: any[]) => []) },
    order: { findUnique: vi.fn() },
    $queryRaw: vi.fn(),
  },
  session: { user: { id: 'u1', role: 'ADMIN' } } as any,
}));
vi.mock('@/server/db', () => ({ prisma: h.db }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/tenancy', () => ({
  tenantAdminOrError: async () => ({ id: 'A' }),
  userCanAccessRestaurant: async (_u: string, r: string) => r === 'A',
}));
vi.mock('@/server/payments/reconcile', () => ({ reconcilePhonePePayment: vi.fn() }));

import { findUserByPhone } from '@/server/user-lookup';
import { maskPhone, toIndianMobileE164 } from '@/server/phone';
import { assertUnzippedSizeOk } from '@/server/menu-io';
import { GET as notifications } from '@/app/api/admin/notifications/route';
import { GET as phonepeStatus } from '@/app/api/payments/phonepe/status/route';
import { GET as ready } from '@/app/api/ready/route';
import { refuseProductionSeed, seedPassword } from '../../prisma/seed-guard';

beforeEach(() => { vi.clearAllMocks(); h.session = { user: { id: 'u1', role: 'ADMIN' } }; });
afterEach(() => vi.unstubAllEnvs());

describe('phones', () => {
  it('normalises Indian mobiles only and masks them', () => {
    expect(toIndianMobileE164('00919999900001')).toBe('+919999900001');
    expect(toIndianMobileE164('+1 999 990 0001')).toBeNull();
    expect(toIndianMobileE164('5999900001')).toBeNull();
    expect(maskPhone('+919999900001')).toBe('***01');
  });
  it('finds an account stored in an older form', async () => {
    h.db.user.findUnique.mockResolvedValue(null);
    h.db.user.findFirst.mockResolvedValue({ id: 'old' });
    expect(await findUserByPhone('+919999900001')).toEqual({ id: 'old' });
    expect(h.db.user.findFirst.mock.calls[0][0].where.phone.in).toEqual(expect.arrayContaining(['9999900001', '919999900001', '+91 99999 00001']));
  });
});

it('the notification log is limited to messages sent for this restaurant, without platform staff addresses', async () => {
  await notifications(new Request('http://x/api/admin/notifications') as any);
  expect(h.db.notificationLog.findMany.mock.calls[0][0].where).toEqual({ restaurantId: 'A', NOT: { to: { in: ['root@example.com'] } } });
});

it('a delivery code in an old notification row is masked for the restaurant', async () => {
  h.db.notificationLog.findMany.mockResolvedValueOnce([{ id: 'n', template: 'delivery.otp', body: 'Your delivery code is 0000. Order ORD-X.' }] as any);
  const [row] = await (await notifications(new Request('http://x/api/admin/notifications') as any)).json();
  expect(row.body).not.toContain('0000');
});

it("PhonePe status is refused for another restaurant's staff and for riders", async () => {
  const get = () => phonepeStatus(new Request('http://x/api?orderId=o1') as any);
  h.db.order.findUnique.mockResolvedValue({ id: 'o1', customerId: 'c', branch: { restaurantId: 'B' }, payments: [] });
  expect((await get()).status).toBe(403);
  h.session = { user: { id: 'r', role: 'RIDER' } };
  expect((await get()).status).toBe(403);
  h.session = { user: { id: 'c', role: 'CUSTOMER' } };
  expect((await get()).status).not.toBe(403);
});

it('readiness does not repeat the database error', async () => {
  h.db.$queryRaw.mockRejectedValue(new Error("Can't reach db-host as secretuser"));
  const r = await ready();
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain('secretuser');
});

describe('workbook size cap', () => {
  /** One-entry zip whose directory lies about size and entry count. */
  const zip = (content: Buffer) => {
    const data = deflateRawSync(content);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(1, 24);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(46, 12); end.writeUInt32LE(30 + data.length, 16);
    return Buffer.concat([local, data, central, end]);
  };
  it('stops a small file that unpacks to more than the cap', () => {
    const bomb = zip(Buffer.alloc(5_000_000));
    expect(bomb.length).toBeLessThan(20_000);
    expect(() => assertUnzippedSizeOk(bomb, 1_000_000)).toThrow(/too large/);
  });
  it('accepts a normal file and leaves non-zip input to the reader', () => {
    expect(() => assertUnzippedSizeOk(zip(Buffer.from('menu')), 1_000_000)).not.toThrow();
    expect(() => assertUnzippedSizeOk(Buffer.from('plain text'))).not.toThrow();
  });
});

describe('demo seeds', () => {
  it('refuse production and the live site', () => {
    const run = (env: Record<string, string>) => () => refuseProductionSeed(env as any);
    expect(run({ NODE_ENV: 'production' })).toThrow();
    expect(run({ NODE_ENV: 'development', NEXTAUTH_URL: 'https://portal.flavrly.in' })).toThrow();
    expect(run({ NODE_ENV: 'production', DEMO_MODE: 'true', NEXTAUTH_URL: 'https://demo.flavrly.in' })).not.toThrow();
    expect(run({ NODE_ENV: 'development', NEXTAUTH_URL: 'http://localhost:3000' })).not.toThrow();
  });
  it('use a random password when none is set', () => {
    vi.stubEnv('SEED_ADMIN_PASSWORD', '');
    const pw = seedPassword('SEED_ADMIN_PASSWORD');
    expect(pw.length).toBeGreaterThanOrEqual(16);
    expect(seedPassword('SEED_ADMIN_PASSWORD')).toBe(pw);
  });
});
