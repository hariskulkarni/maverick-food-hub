/** D1: no approval without a valid FSSAI licence; the owner is told and the real outcome is returned. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ row: null as any, updates: [] as any[], audits: [] as any[], email: vi.fn(), sms: vi.fn() }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({}) }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 's', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/audit', () => ({ audit: async (action: string, o: any) => { h.audits.push({ action, ...o }); } }));
vi.mock('@/server/revalidate', () => ({ revalidateRestaurantSurfaces: () => {} }));
vi.mock('@/server/notifications', () => ({ notify: { email: h.email, sms: h.sms } }));
vi.mock('@/server/db', () => ({
  prisma: {
    restaurant: {
      findUnique: async () => h.row,
      update: async ({ data }: any) => { h.updates.push(data); return { ...h.row, ...data }; },
    },
    branch: { findFirst: async () => ({ id: 'b1' }), update: async ({ data }: any) => { h.updates.push(data); } },
  },
}));

import { POST as approve } from '@/app/api/platform/restaurants/[id]/approve/route';
import { POST as fssai } from '@/app/api/platform/restaurants/[id]/fssai/route';
import { POST as reject } from '@/app/api/platform/restaurants/[id]/reject/route';

const call = (fn: any, body?: unknown) => fn(new Request('http://x/', { method: 'POST', body: body ? JSON.stringify(body) : undefined }), { params: Promise.resolve({ id: 'r1' }) }) as Promise<Response>;
const branch = (over = {}) => ({ name: 'Main', isActive: true, fssaiLicenseNumber: '10020042007183', fssaiExpiresOn: new Date('2099-01-31'), fssaiCheckedOn: null, ...over });

beforeEach(() => {
  h.updates.length = 0;
  h.audits.length = 0;
  h.email.mockReset().mockResolvedValue({ ok: false, error: 'No EMAIL provider configured (mock notifier)' });
  h.sms.mockReset().mockResolvedValue({ ok: true });
  h.row = { status: 'PENDING', approvedAt: null, slug: 'test', name: 'Test Kitchen', branches: [branch()], _count: { children: 0 }, contactEmail: null, contactPhone: '+910000000000', rejectedReason: null, owner: { id: 'o', email: 'owner@example.test', phone: null } };
});

describe('approve', () => {
  it.each([
    [{ fssaiLicenseNumber: null }, /missing/],
    [{ fssaiLicenseNumber: '123' }, /14 digits/],
    [{ fssaiExpiresOn: null }, /expiry date missing/],
    [{ fssaiExpiresOn: new Date('2020-01-31') }, /expired/],
  ])('refuses %o', async (over, message) => {
    h.row.branches = [branch(over)];
    const r = await call(approve);
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(message);
    expect(h.updates).toHaveLength(0);
    expect(h.email).not.toHaveBeenCalled();
  });

  it('accepts a licence without an end date once it was checked on FoSCoS', async () => {
    h.row.branches = [branch({ fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') })];
    expect((await call(approve)).status).toBe(200);
  });

  it('ignores closed branches, and needs an active one unless the restaurant has outlets', async () => {
    const closed = branch({ isActive: false, fssaiLicenseNumber: null });
    h.row.branches = [branch(), closed];
    expect((await call(approve)).status).toBe(200);
    h.row.branches = [closed];
    expect((await call(approve)).status).toBe(422);
    h.row._count.children = 2;
    expect((await call(approve)).status).toBe(200);
    h.row.branches = [branch({ fssaiLicenseNumber: null })];
    expect((await call(approve)).status).toBe(422);
  });

  it('approves and reports what each channel really did', async () => {
    const r = await call(approve);
    expect(r.status).toBe(200);
    expect(h.updates[0]).toMatchObject({ status: 'PENDING', approvedAt: expect.any(Date) }); // customers see it after Go live
    expect((await r.json()).ownerNotice).toEqual({
      email: { to: 'owner@example.test', sent: false, error: 'No EMAIL provider configured (mock notifier)' },
      sms: { to: '+910000000000', sent: true },
    });
  });

  it('reactivating a suspended restaurant sends no application message', async () => {
    h.row.status = 'SUSPENDED';
    expect((await (await call(approve)).json()).ownerNotice).toBeNull();
    expect(h.updates[0].status).toBe('ACTIVE');
    expect(h.sms).not.toHaveBeenCalled();
  });

  it('opens it to customers only on Go live, and never before approval', async () => {
    expect((await call(approve, { goLive: true })).status).toBe(409);
    expect(h.updates).toHaveLength(0);
    h.row.approvedAt = new Date('2026-12-31');
    await call(approve); // pressed twice: still waiting, and the owner is not told again
    expect(h.updates[0]).toMatchObject({ status: 'PENDING', approvedAt: h.row.approvedAt });
    expect(h.sms).not.toHaveBeenCalled();
    expect((await call(approve, { goLive: true })).status).toBe(200);
    expect(h.updates[1].status).toBe('ACTIVE');
  });
});

describe('FSSAI form of the platform team', () => {
  const body = { branchId: 'b1', number: '10020042007183' };
  it('needs an end date or a FoSCoS check', async () => {
    expect((await call(fssai, { ...body, expiresOn: '', checkedOn: '' })).status).toBe(400);
    expect((await call(fssai, { ...body, expiresOn: '', checkedOn: '2099-01-01' })).status).toBe(400);
    expect(h.updates).toHaveLength(0);
    expect((await call(fssai, { ...body, expiresOn: '', checkedOn: '2026-12-30' })).status).toBe(200);
    expect(h.updates[0]).toEqual({ fssaiLicenseNumber: body.number, fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') });
    expect(h.audits[0]).toMatchObject({ actorId: 's', after: { fssaiCheckedOn: new Date('2026-12-30') } });
  });
  it('removes or replaces the photo only when told to', async () => {
    const dated = { ...body, expiresOn: '2099-01-31' };
    await call(fssai, dated);
    expect(h.updates[0]).not.toHaveProperty('fssaiLicenseImageUrl');
    await call(fssai, { ...dated, imageUrl: null });
    await call(fssai, { ...dated, imageUrl: '/uploads/food-licenses/new.jpg' });
    expect(h.updates.slice(1).map((u) => u.fssaiLicenseImageUrl)).toEqual([null, '/uploads/food-licenses/new.jpg']);
    expect((await call(fssai, { ...dated, imageUrl: 'javascript:alert(1)' })).status).toBe(400);
  });
});

describe('reject', () => {
  it('needs a reason, then records, audits and tells the owner', async () => {
    expect((await call(reject, {})).status).toBe(400);
    expect(h.updates).toHaveLength(0);
    const r = await call(reject, { reason: 'Licence photo unreadable' });
    expect(r.status).toBe(200);
    expect(h.updates[0]).toEqual({ status: 'REJECTED', rejectedReason: 'Licence photo unreadable', approvedAt: null });
    expect(h.audits[0].action).toBe('restaurant.reject');
    expect(h.email).toHaveBeenCalledTimes(1);
  });
});
