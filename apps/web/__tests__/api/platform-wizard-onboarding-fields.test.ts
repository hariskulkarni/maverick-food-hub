/**
 * Super-admin wizard: the compulsory FSSAI licence and default opening hours are
 * validated and written onto the first branch (so the owner's readiness check
 * starts with them filled in).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ branchData: null as any, created: [] as any[], mixedCase: false, oldPhone: false, session: { user: { id: 's', role: 'SUPER_ADMIN' } } as any }));

vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/revalidate', () => ({ revalidateRestaurantSurfaces: () => {} }));
vi.mock('@/server/qr', () => ({ ensureRestaurantQr: async () => ({ created: true }) }));
vi.mock('argon2', () => ({ default: { hash: async () => 'hash' } }));
vi.mock('@/server/db', () => {
  const tx = {
    user: { create: async ({ data }: any) => { h.created.push(data); return { id: 'u-' + data.role, ...data }; } },
    restaurant: { create: async ({ data }: any) => ({ id: 'r1', slug: data.slug }) },
    restaurantUser: { create: async () => ({}) },
    branch: { create: async ({ data }: any) => { h.branchData = data; return { id: 'b1' }; } },
    branchUser: { create: async () => ({}) },
    category: { create: async () => ({ id: 'c1' }) },
    menuItem: { create: async () => ({}) },
    restaurantTable: { createMany: async () => ({}) },
    riderProfile: { create: async () => ({}) },
  };
  return {
    prisma: {
      user: {
        findUnique: async ({ where }: any) => (where.id ? { id: where.id, email: 'Owner@Spice.in' } : null),
        findFirst: async ({ where }: any) => (h.oldPhone && where.phone.in.includes('9999900001') ? { id: 'old', phone: '9999900001' } : null),
      },
      $queryRaw: async () => (h.mixedCase ? [{ id: 'old' }] : []),
      restaurant: { findUnique: async () => null, findFirst: async () => null },
      branch: { findUnique: async () => null },
      $transaction: async (fn: any) => fn(tx),
    },
  };
});

import { POST } from '@/app/api/platform/restaurants/wizard/route';

const base = () => ({
  identity: { name: 'Spice Garden', commissionPct: 15 },
  brand: { mode: 'solo' },
  branch: { name: 'Main', line1: '12 MG Road', city: 'Bengaluru', postalCode: '560001', latitude: 12.97, longitude: 77.59, fssaiLicenseNumber: '10020042007183', fssaiExpiresOn: '2099-01-31' } as any,
  staff: [
    { role: 'ADMIN', email: 'owner@spice.in', tempPassword: 'abcdefgh12' },
    { role: 'KITCHEN', email: 'kitchen@spice.in', tempPassword: 'abcdefgh34' },
  ],
  seedStarterMenu: false,
});
const post = (body: unknown) => POST(new Request('http://x/api/platform/restaurants/wizard', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any);

beforeEach(() => { h.branchData = null; h.created = []; h.mixedCase = false; h.oldPhone = false; });

describe('platform wizard onboarding fields', () => {
  it('writes FSSAI and 7 hour rows onto the first branch', async () => {
    const body = base();
    body.branch.hours = Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, openMin: 660, closeMin: 1380 }));
    const r = await post(body);
    expect(r.status).toBe(201);
    expect(h.branchData.fssaiLicenseNumber).toBe('10020042007183');
    expect(h.branchData.fssaiExpiresOn).toEqual(new Date('2099-01-31'));
    expect(h.branchData.hours.create).toHaveLength(7);
  });

  it('refuses a branch without a map pin, also 0, 0 and half a pin', async () => {
    for (const [latitude, longitude] of [[0, 0], [null, null], [null, 77.59]]) {
      const body = base();
      Object.assign(body.branch, { latitude, longitude });
      expect((await post(body)).status).toBe(400);
    }
    expect(h.created).toEqual([]);
  });

  it('refuses a staff email that exists in another letter case', async () => {
    h.mixedCase = true;
    const r = await post(base());
    expect(r.status).toBe(409);
    expect(h.created).toEqual([]);
  });

  it('stores rider phones in one form, and refuses a number taken in an older form or not Indian', async () => {
    const withRider = (phone: string) => post({ ...base(), riders: [{ phone }] });
    expect((await withRider('99999 00001')).status).toBe(201);
    expect(h.created.find((u) => u.role === 'RIDER').phone).toBe('+919999900001');
    h.oldPhone = true;
    expect((await withRider('+919999900001')).status).toBe(409);
    expect((await withRider('12345678')).status).toBe(400);
  });

  it('writes no hour rows when hours are omitted', async () => {
    expect((await post(base())).status).toBe(201);
    expect(h.branchData.hours).toBeUndefined();
  });

  it.each([{ fssaiLicenseNumber: undefined }, { fssaiExpiresOn: undefined }, { fssaiExpiresOn: '2020-01-01' }])('refuses a live restaurant without a valid licence: %o', async (patch) => {
    const body = base();
    Object.assign(body.branch, patch);
    expect((await post(body)).status).toBe(400);
    expect(h.branchData).toBeNull();
  });

  it('takes a licence without an end date with the day it was checked on FoSCoS', async () => {
    const body = base();
    Object.assign(body.branch, { fssaiExpiresOn: '', fssaiCheckedOn: '2026-12-30' });
    expect((await post(body)).status).toBe(201);
    expect(h.branchData).toMatchObject({ fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') });
  });

  it('rejects a malformed FSSAI number', async () => {
    const body = base();
    body.branch.fssaiLicenseNumber = '12345';
    expect((await post(body)).status).toBe(400);
  });
});
