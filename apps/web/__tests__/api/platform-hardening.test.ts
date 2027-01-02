/** Platform console routes: what they return, what they record and what they refuse. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  session: null as any,
  sec: {} as any,
  setSec: vi.fn(async () => {}),
  audit: vi.fn(async () => {}),
  db: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    riderProfile: { findUnique: vi.fn(), update: vi.fn() },
    riderBirthDate: { findUnique: vi.fn(async () => ({ dateOfBirth: new Date('1990-05-01') })) },
    riderAssignment: { findMany: vi.fn(async () => []), aggregate: vi.fn(async () => ({})) },
    riderApplication: { updateMany: vi.fn() },
    notificationLog: { create: vi.fn() },
    wallet: { upsert: vi.fn(async () => ({ id: 'w1' })), updateMany: vi.fn() },
    walletTransaction: { create: vi.fn() },
    trainingModule: { create: vi.fn() },
    restaurant: { findUnique: vi.fn(), update: vi.fn(async () => ({ id: 'r1', slug: 'r', status: 'SUSPENDED' })), delete: vi.fn() },
    branch: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []), deleteMany: vi.fn() },
    qrCode: { create: vi.fn() },
    order: { findUnique: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn(),
  } as any,
}));
vi.mock('@/server/db', () => ({ prisma: m.db }));
vi.mock('@/server/auth', () => ({ auth: async () => m.session }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => m.session }));
vi.mock('@/server/realtime-authz', () => ({ authorizeRealtimeChannel: async () => true }));
vi.mock('@/server/audit', () => ({ audit: m.audit }));
vi.mock('@/server/revalidate', () => ({ revalidateRestaurantSurfaces: vi.fn() }));
vi.mock('@/server/qr-image', () => ({ qrPngDataUrl: vi.fn(), qrScanUrl: vi.fn() }));
vi.mock('@/server/2fa', async (orig) => ({ ...(await orig<typeof import('@/server/2fa')>()), getPlatformSecurity: async () => m.sec, setPlatformSecurity: m.setSec }));
vi.mock('@/server/otp', () => ({
  getOtpMode: async () => 'demo', setOtpMode: async () => {}, realOtpDeliveryConfigured: () => false, otpDemoAllowed: () => true,
}));

import { GET as getRider, PATCH as patchRider } from '@/app/api/platform/riders/[id]/route';
import { PATCH as patchSecurity } from '@/app/api/platform/security/route';
import { PATCH as patchUser } from '@/app/api/platform/users/[id]/route';
import { PATCH as patchRestaurant, DELETE as deleteRestaurant } from '@/app/api/platform/restaurants/[id]/route';
import { POST as restore } from '@/app/api/platform/restaurants/[id]/restore/route';
import { POST as createQr } from '@/app/api/platform/restaurants/[id]/qr/route';
import { POST as reject } from '@/app/api/platform/rider-applications/[id]/reject/route';
import { POST as createModule } from '@/app/api/platform/training-modules/route';
import { GET as getOrder } from '@/app/api/platform/orders/[id]/route';
import { GET as events } from '@/app/api/events/route';
import { NextRequest } from 'next/server';

const ctx = { params: Promise.resolve({ id: 'r1' }) };
const send = (body: unknown, method = 'POST') =>
  new NextRequest('http://x/api', { method, body: JSON.stringify(body), headers: { 'x-real-ip': '192.0.2.1', 'x-forwarded-for': '203.0.113.9, 192.0.2.1' } });
const actions = () => m.audit.mock.calls.map((c: any[]) => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
  m.session = { user: { id: 'sa1', role: 'SUPER_ADMIN' } };
  m.sec = { allowlist: ['192.0.2.1'], lockoutMinutes: 15 };
  m.db.$transaction.mockImplementation(async (fn: any) => fn(m.db));
});

describe('rider detail', () => {
  it('asks for named user fields only and drops the push token', async () => {
    m.db.riderProfile.findUnique.mockResolvedValue({ id: 'r1', expoPushToken: 'fake-push', _count: { assignments: 0 }, user: { id: 'u1' } });
    const res = await getRider(send({}), ctx);
    expect(await res.text()).not.toContain('fake-push');
    expect(m.db.riderProfile.findUnique.mock.calls[0][0].include.user).toEqual({ select: { id: true, name: true, phone: true, suspendedAt: true, deletedAt: true } });
    expect((m.db.riderAssignment.findMany.mock.calls as any)[0][0].include.order.select).not.toHaveProperty('deliveryOtp');
  });
  it('records an earnings change and an approval, with the real address', async () => {
    m.db.riderProfile.findUnique.mockResolvedValue({ userId: 'u1', approvedAt: null, totalEarnings: 10 });
    m.db.riderProfile.update.mockResolvedValue({ totalEarnings: 60 });
    expect((await patchRider(send({ earningsBonus: 50, approve: true }, 'PATCH'), ctx)).status).toBe(200);
    expect(actions()).toEqual(['rider.earnings.adjust', 'rider.approve']);
    expect(m.audit).toHaveBeenCalledWith('rider.earnings.adjust', expect.objectContaining({ actorId: 'sa1', ipAddress: '192.0.2.1' }));
  });
  it('refuses an absurd amount', async () => {
    expect((await patchRider(send({ earningsBonus: 1e9 }, 'PATCH'), ctx)).status).toBe(400);
    expect(m.db.riderProfile.update).not.toHaveBeenCalled();
  });
});

describe('security settings', () => {
  it('changing the code mode leaves the allowlist and lockout alone', async () => {
    expect((await patchSecurity(send({ otpMode: 'production' }, 'PATCH'))).status).toBe(200);
    expect(m.setSec).not.toHaveBeenCalled();
    expect(m.audit).toHaveBeenCalledWith('platform.security.update', expect.objectContaining({ after: { allowlistCount: 1, lockoutMinutes: 15, otpMode: 'production' } }));
  });
  it('sends only the changed field to the store', async () => {
    await patchSecurity(send({ lockoutMinutes: 30 }, 'PATCH'));
    expect(Object.keys((m.setSec.mock.calls as any)[0][0])).toEqual(['lockoutMinutes']);
  });
  it('can clear the list, and refuses entries that match nothing', async () => {
    await patchSecurity(send({ allowlist: [] }, 'PATCH'));
    expect(m.setSec).toHaveBeenCalledWith({ allowlist: [] });
    m.setSec.mockClear();
    for (const bad of ['home', '10.0.0.0/99', '10.0.0/8', '2001:db8::/32']) {
      expect((await patchSecurity(send({ allowlist: [bad] }, 'PATCH'))).status).toBe(400);
    }
    expect(m.setSec).not.toHaveBeenCalled();
    m.setSec.mockClear();
    const noOwnIp = await patchSecurity(send({ allowlist: ['10.0.0.0/8', '2001:db8::1'] }, 'PATCH'));
    expect([noOwnIp.status, (await noOwnIp.json()).code]).toEqual([409, 'own_ip_missing']);
    expect(m.setSec).not.toHaveBeenCalled();
    expect((await patchSecurity(send({ allowlist: ['10.0.0.0/8', '2001:db8::1'], confirmOwnIpMissing: true }, 'PATCH'))).status).toBe(200);
  });
});

describe('wallet adjustment', () => {
  beforeEach(() => m.db.user.findUnique.mockResolvedValue({ id: 'r1', name: 'Old', suspendedAt: null }));
  it('moves the balance atomically', async () => {
    m.db.wallet.updateMany.mockResolvedValue({ count: 1 });
    expect((await patchUser(send({ walletDelta: -20 }, 'PATCH'), ctx)).status).toBe(200);
    expect(m.db.wallet.updateMany).toHaveBeenCalledWith({ where: { id: 'w1', balance: { gte: 20 } }, data: { balance: { increment: -20 } } });
  });
  it('books the same request once', async () => {
    m.db.wallet.updateMany.mockResolvedValue({ count: 1 });
    m.db.walletTransaction.create.mockRejectedValueOnce(Object.assign(new Error('exists'), { code: 'P2002' }));
    const r = await patchUser(send({ walletDelta: 20, requestId: 'app-0123456789abcdef' }, 'PATCH'), ctx);
    expect([r.status, (await r.json()).repeated]).toEqual([200, true]);
    expect(m.audit).not.toHaveBeenCalled();
  });
  it('answers 400 and writes nothing when the balance is too low', async () => {
    m.db.wallet.updateMany.mockResolvedValue({ count: 0 });
    expect((await patchUser(send({ walletDelta: -20, name: 'New' }, 'PATCH'), ctx)).status).toBe(400);
    expect(m.db.walletTransaction.create).not.toHaveBeenCalled();
    expect(m.db.user.update).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });
});

describe('restaurant changes are recorded', () => {
  it('commission', async () => {
    m.db.restaurant.findUnique.mockResolvedValue({ id: 'r1', slug: 'r', commissionPct: 15 });
    await patchRestaurant(send({ commissionPct: 5 }, 'PATCH'), ctx);
    expect(m.audit).toHaveBeenCalledWith('restaurant.commission.update', expect.objectContaining({ before: { commissionPct: 15 }, after: { commissionPct: 5 } }));
  });
  it('delete and restore', async () => {
    m.db.restaurant.findUnique.mockResolvedValue({ slug: 'r', name: 'R' });
    expect((await deleteRestaurant(send({}, 'DELETE'), ctx)).status).toBe(200);
    expect((await restore(send({}), ctx)).status).toBe(200);
    expect(actions()).toEqual(['restaurant.delete', 'restaurant.restore']);
  });
  it('a failed delete does not show the database error', async () => {
    m.db.restaurant.findUnique.mockResolvedValue({ slug: 'r', name: 'R' });
    m.db.$transaction.mockRejectedValue(new Error('internal-table-detail'));
    const res = await deleteRestaurant(send({}, 'DELETE'), ctx);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('internal-table-detail');
  });
  it('a QR code cannot point at another restaurant', async () => {
    m.db.restaurant.findUnique.mockResolvedValue({ id: 'r1' });
    expect((await createQr(send({ type: 'RESTAURANT', branchId: 'other' }), ctx)).status).toBe(400);
    expect(m.db.qrCode.create).not.toHaveBeenCalled();
  });
});

it('only a pending rider application can be rejected, and it is recorded', async () => {
  m.db.riderApplication.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  expect((await reject(send({ reason: 'x' }), ctx)).status).toBe(200);
  expect((await reject(send({}), ctx)).status).toBe(409);
  expect(actions()).toEqual(['rider.application.reject']);
});

it.each(['isActive', 'isRequired', 'blocksShift'])('a developer cannot create a training module with %s', async (flag) => {
  m.session = { user: { id: 'd1', role: 'DEVELOPER' } };
  expect((await createModule(send({ title: 'Test', audience: 'RIDER', category: 'SAFETY', [flag]: true }))).status).toBe(403);
  expect(m.db.trainingModule.create).not.toHaveBeenCalled();
});

it('order detail leaves out the handover codes', async () => {
  m.db.order.findUnique.mockResolvedValue({ id: 'o1', deliveryOtp: 'code-a', pickupCode: 'code-b', payments: [], refunds: [] });
  const body = await (await getOrder(send({}), ctx)).text();
  expect(body).toContain('o1');
  expect(body).not.toMatch(/code-a|code-b/);
});

it('an event stream ends by itself, so access is checked again', async () => {
  vi.useFakeTimers();
  try {
    const res = await events(new NextRequest('http://x/api/events?channel=order:1'));
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const done = res.text();
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(await done).toContain(': connected order:1');
  } finally {
    vi.useRealTimers();
  }
});
