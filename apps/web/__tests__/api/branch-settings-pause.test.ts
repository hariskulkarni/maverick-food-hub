/** Switching a branch on or off in Settings ends any earlier pause; saving other fields leaves the pause alone. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ isActive: false, calls: [] as string[], audits: [] as any[], branch: {} as object, saved: {} as any }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => ({ id: 'r1' }) }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'ADMIN' } }) }));
vi.mock('@/server/audit', () => ({ audit: async (_: string, o: any) => { h.audits.push(o); } }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/db', () => {
  const tx = {
    job: { updateMany: vi.fn(async ({ data }: any) => { h.calls.push(`pause ${data.status}`); return { count: 1 }; }) },
    branch: { update: vi.fn(async ({ data }: any) => { h.calls.push('branch'); h.saved = data; }) },
    operatingHours: { deleteMany: vi.fn(), createMany: vi.fn() },
  };
  return { prisma: { job: {}, branch: { findFirst: async () => ({ id: 'b1', isActive: h.isActive, ...h.branch }), findUnique: async () => ({}) }, $transaction: (fn: any) => fn(tx) } };
});

import { PATCH } from '@/app/api/admin/settings/branch/[id]/route';

const save = (body: object) => PATCH(new Request('http://x/', { method: 'PATCH', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: 'b1' }) });
beforeEach(() => { h.calls = []; h.audits = []; h.branch = {}; });

describe('branch settings and pauses', () => {
  it.each([[true, false], [false, true]])('active %s to %s cancels the pending pause first, in the same transaction', async (from, to) => {
    h.isActive = from;
    expect((await save({ isActive: to })).status).toBe(200);
    expect(h.calls).toEqual(['pause CANCELLED', 'branch']);
  });
  it('saving other fields during a pause keeps the pause', async () => {
    h.isActive = false;
    await save({ taxRatePct: 5 });
    await save({ taxRatePct: 5, isActive: false });
    expect(h.calls).toEqual(['branch', 'branch']);
  });
});

describe('branch settings are checked', () => {
  const full = { postalCode: '411001', phone: '9876543210', latitude: 18.52, longitude: 73.85, fssaiIssuedOn: null, fssaiExpiresOn: new Date('2030-01-01') };
  const week = (over: object) => Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, openMin: 660, closeMin: 1380, closed: false, ...(d === 1 ? over : {}) }));
  it.each([
    [{ postalCode: 'abc' }], [{ postalCode: '' }], [{ phone: 'hello' }], [{ email: 'x' }], [{ name: ' ' }], [{ city: '' }],
    [{ latitude: null }], [{ latitude: null, longitude: null }], [{ fssaiIssuedOn: '2031-01-01' }], [{ hours: week({ openMin: 0, closeMin: 0 }) }],
  ])('refuses %j', async (body) => {
    h.branch = full;
    expect((await save(body)).status).toBe(400);
    expect(h.calls).toEqual([]);
  });
  it('takes a licence without an end date only with a FoSCoS check, and records who and when', async () => {
    h.branch = { ...full, fssaiLicenseNumber: '10000000000000', fssaiCheckedOn: null };
    expect((await save({ fssaiExpiresOn: null })).status).toBe(400);
    expect((await save({ fssaiExpiresOn: null, fssaiCheckedOn: '2099-01-01' })).status).toBe(400);
    expect(h.audits).toEqual([]);
    expect((await save({ fssaiExpiresOn: null, fssaiCheckedOn: '2026-12-30' })).status).toBe(200);
    expect(h.saved).toMatchObject({ fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') });
    expect(h.audits[0]).toMatchObject({ actorId: 'u1', before: { fssaiCheckedOn: null }, after: { fssaiCheckedOn: new Date('2026-12-30') } });
    // A new number needs its own check.
    h.branch = { ...full, fssaiLicenseNumber: '10000000000000', fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') };
    expect((await save({ fssaiLicenseNumber: '20000000000000' })).status).toBe(400);
    expect((await save({ taxRatePct: 5 })).status).toBe(200);
    expect(h.audits).toHaveLength(1);
  });
  it('clears an optional field, and leaves old wrong values alone when they do not change', async () => {
    h.branch = { ...full, postalCode: 'old', latitude: null, longitude: null };
    const r = await save({ phone: '', state: '', postalCode: 'old', latitude: null, longitude: null, hours: week({ closed: true, openMin: 0, closeMin: 0 }) });
    expect(r.status).toBe(200);
    expect(h.saved).toMatchObject({ phone: null, state: null });
  });
});
