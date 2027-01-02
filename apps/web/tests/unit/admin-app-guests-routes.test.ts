/** The staff app's GET routes for guests and support: who is refused, whose rows are read, and nothing more than the pages show. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  gate: null as unknown, platform: null as unknown, asked: [] as string[], audit: vi.fn(),
  branch: { count: vi.fn(), findMany: vi.fn() }, reservation: { findMany: vi.fn() }, restaurantTable: { findFirst: vi.fn(), findMany: vi.fn() },
  qrCode: { findFirst: vi.fn() }, supportTicket: { findMany: vi.fn(), groupBy: vi.fn() }, order: { findMany: vi.fn() }, orderFeedback: { findMany: vi.fn() },
  mint: vi.fn(async (o: object) => ({ id: 'q1', code: 'NEWCODE1', scanCount: 0, ...o })),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/db', () => ({ prisma: m }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'ADMIN' } }) }));
vi.mock('@/server/audit', () => ({ audit: m.audit }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => m.gate }));
vi.mock('@/server/api-auth', () => ({ requireCapabilityApi: async (c: string) => { m.asked.push(c); return m.platform; } }));
vi.mock('@/server/qr', () => ({ mintQrCode: m.mint, ensureReviewQr: async (id: string) => ({ qr: { code: `R-${id}`, scanCount: 4 } }) }));
vi.mock('@/server/qr-image', () => ({ qrScanUrl: (c: string) => `https://x/qr/${c}`, qrPngDataUrl: async () => 'data:image/png;base64,AA' }));

import { GET as reservations } from '@/app/api/app/admin/guests/reservations/route';
import { GET as reviewKit } from '@/app/api/app/admin/guests/review-kit/route';
import { GET as tables } from '@/app/api/app/admin/guests/tables/route';
import { POST as tableQr } from '@/app/api/app/admin/guests/tables/[id]/qr/route';
import { GET as feedback } from '@/app/api/app/admin/support/feedback/route';
import { GET as tickets } from '@/app/api/app/admin/support/tickets/route';

const qr = (id = 't1') => tableQr(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  m.asked = [];
  m.gate = { id: 'r1', name: 'Spice', logoUrl: null, tagline: null, dineInEnabled: true, razorpayKey: 'SECRET' };
  m.platform = { user: { id: 'u2' } };
  m.branch.count.mockResolvedValue(2);
  m.branch.findMany.mockResolvedValue([{ id: 'b1', name: 'Main' }]);
});

describe('guest routes of the restaurant', () => {
  it('pass on the refusal of the gate and read nothing', async () => {
    for (const status of [401, 403]) {
      m.gate = Response.json({ error: 'no' }, { status });
      for (const call of [reservations, tables, reviewKit, qr]) expect((await call()).status).toBe(status);
    }
    for (const read of [m.branch.count, m.branch.findMany, m.restaurantTable.findFirst]) expect(read).not.toHaveBeenCalled();
    expect(m.mint).not.toHaveBeenCalled();
  });

  it('reservations: of the own restaurant, without payment references', async () => {
    const row = { id: 'a', code: 'RS1', partySize: 2, depositAmount: '200.00', depositPaid: true, depositPaymentRef: 'SECRET', depositProviderOrderId: 'SECRET', branch: { name: 'Main' }, table: null, customer: { id: 'SECRET', name: 'Ravi', phone: '000', email: 'SECRET' } };
    m.reservation.findMany.mockResolvedValue([row]);
    const r = await reservations();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(text)).toMatchObject({ noBranch: false, showBranch: true, dineInEnabled: true, upcoming: [{ depositAmount: 200, customer: { name: 'Ravi' } }], past: [{ id: 'a' }] });
    for (const [q] of m.reservation.findMany.mock.calls) expect(q.where.branch).toEqual({ restaurantId: 'r1' });
    m.branch.count.mockResolvedValue(0);
    expect(await (await reservations()).json()).toMatchObject({ noBranch: true, upcoming: [] });
  });

  it('tables and the review kit: of the own restaurant, nothing else of it', async () => {
    m.restaurantTable.findMany.mockResolvedValue([{ id: 't1', name: 'T1' }]);
    const r = await tables();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ dineInEnabled: true, branches: [{ id: 'b1', name: 'Main' }], tables: [{ id: 't1', name: 'T1' }] });
    expect(m.restaurantTable.findMany.mock.calls[0]![0].where).toEqual({ branch: { restaurantId: 'r1' } });
    const kit = await reviewKit();
    expect(kit.headers.get('cache-control')).toBe('no-store');
    expect(await kit.json()).toEqual({ restaurant: { name: 'Spice', logoUrl: null, tagline: null }, qr: { code: 'R-r1', url: 'https://x/qr/R-r1', png: 'data:image/png;base64,AA', scanCount: 4 } });
  });

  it('table QR: made once, never for a table of another restaurant', async () => {
    m.restaurantTable.findFirst.mockResolvedValue(null);
    expect((await qr('foreign')).status).toBe(404);
    expect(m.restaurantTable.findFirst.mock.calls[0]![0].where).toEqual({ id: 'foreign', isActive: true, branch: { restaurantId: 'r1' } });
    expect(m.mint).not.toHaveBeenCalled();

    m.restaurantTable.findFirst.mockResolvedValue({ id: 't1', name: 'T1', branchId: 'b1', branch: { name: 'Main' } });
    m.qrCode.findFirst.mockResolvedValue(null);
    expect(await (await qr()).json()).toMatchObject({ table: { name: 'T1', branch: 'Main' }, qr: { code: 'NEWCODE1', url: 'https://x/qr/NEWCODE1' } });
    expect(m.mint).toHaveBeenCalledWith({ restaurantId: 'r1', type: 'TABLE', branchId: 'b1', tableId: 't1' });
    expect(m.audit).toHaveBeenCalledTimes(1);

    m.qrCode.findFirst.mockResolvedValue({ code: 'OLD', scanCount: 9 });
    expect(await (await qr()).json()).toMatchObject({ qr: { code: 'OLD', scanCount: 9 } });
    expect(m.mint).toHaveBeenCalledTimes(1);
  });
});

describe('support routes of the platform', () => {
  it('need ops:read', async () => {
    m.platform = Response.json({ error: 'no' }, { status: 403 });
    for (const call of [tickets, feedback]) expect((await call()).status).toBe(403);
    expect(m.asked).toEqual(['ops:read', 'ops:read']);
    expect(m.supportTicket.findMany).not.toHaveBeenCalled();
    expect(m.orderFeedback.findMany).not.toHaveBeenCalled();
  });

  it('tickets: with the order code and the counts', async () => {
    m.supportTicket.findMany.mockResolvedValue([{ id: 'k1', orderId: 'o1' }, { id: 'k2', orderId: null }]);
    m.supportTicket.groupBy.mockResolvedValue([{ status: 'OPEN', _count: 2 }]);
    m.order.findMany.mockResolvedValue([{ id: 'o1', code: 'ORD-1' }]);
    const r = await tickets();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ tickets: [{ id: 'k1', orderId: 'o1', orderCode: 'ORD-1' }, { id: 'k2', orderId: null, orderCode: null }], stats: { OPEN: 2, IN_PROGRESS: 0, RESOLVED: 0, CLOSED: 0 } });
  });

  it('feedback: totals, per restaurant, per rider and the newest', async () => {
    m.orderFeedback.findMany.mockResolvedValue([{
      id: 'f1', orderId: 'o1', customerId: 'SECRET', foodRating: 4, deliveryRating: 2, overallRating: 1, comment: 'Late', issueTags: ['LATE_DELIVERY'], imageUrl: null, createdAt: '2027-01-01T00:00:00Z', editedAt: null,
      order: { code: 'ORD-1', branch: { restaurantId: 'r1', restaurant: { name: 'Spice' } }, assignment: { riderId: 'd1', rider: { user: { name: 'Kiran', phone: '000' } } } },
    }]);
    const r = await feedback();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(text)).toMatchObject({
      overall: { count: 1, lowOverallCount: 1 }, byRestaurant: [{ restaurantId: 'r1', name: 'Spice' }], byRider: [{ riderId: 'd1', name: 'Kiran', lowDeliveryCount: 1 }],
      recent: [{ id: 'f1', comment: 'Late', order: { id: 'o1', code: 'ORD-1', restaurant: 'Spice', rider: 'Kiran' } }],
    });
  });
});
