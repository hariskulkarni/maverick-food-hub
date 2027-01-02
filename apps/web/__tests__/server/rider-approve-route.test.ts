/**
 * H24 — rider-application approval must never flip an existing privileged user to
 * RIDER, nor touch any other person's account: only an unclaimed phone, or a rider
 * who already belongs to this restaurant.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let existingUser: any = null;
let ownProfile: any = null;
const calls: string[] = [];

vi.mock('@/server/tenancy', async () => ({ requireRestaurant: async () => ({ id: 'rest1', name: 'R' }), ...(await import('../helpers/tenant-admin-mock')).tenantAdminMocks(() => (async () => ({ id: 'rest1', name: 'R' }))()) }));
vi.mock('@/server/notifications', () => ({ notify: { sms: vi.fn().mockResolvedValue({ ok: true }) } }));
vi.mock('@/server/rider-birth-date', () => ({ saveBirthDate: async () => { calls.push('birthDate'); } }));
vi.mock('@/lib/brand', () => ({ brand: { name: 'Flavrly' } }));
vi.mock('@/server/db', () => ({
  prisma: {
    $transaction: async (fn: any) => fn((await import('@/server/db')).prisma),
    riderApplication: { findUnique: async () => ({ id: 'app1', restaurantId: 'rest1', status: 'PENDING', phone: '+919999900001', name: 'Rider', vehicleType: 'BIKE', vehicleNumber: 'KA01', dateOfBirth: new Date('1990-05-01') }), update: async () => { calls.push('app.update'); return {}; } },
    branch: { findFirst: async () => ({ id: 'b1', restaurantId: 'rest1' }) },
    user: {
      findFirst: async () => null,
      findUnique: async () => existingUser,
      update: async () => { calls.push('user.update'); return { id: 'u1' }; },
      create: async () => { calls.push('user.create'); return { id: 'u-new' }; }
    },
    riderProfile: { create: async () => ({}), findFirst: async () => ownProfile, findUniqueOrThrow: async () => ({ vehicleType: 'BIKE', isOnline: false }), update: async () => { calls.push('profile.update'); return {}; } }
  }
}));

import { POST } from '@/app/api/admin/rider-applications/[id]/approve/route';
const post = () => POST(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branchId: 'b1' }) }) as any, { params: Promise.resolve({ id: 'app1' }) });

beforeEach(() => { existingUser = null; ownProfile = null; calls.length = 0; });

describe('H24: rider approval promotion guard', () => {
  it('refuses to flip a SUPER_ADMIN to RIDER (409, no writes)', async () => {
    existingUser = { id: 'su', phone: '+919999900001', role: 'SUPER_ADMIN', name: 'Boss' };
    const res = await post();
    expect(res.status).toBe(409);
    expect(calls).not.toContain('user.update');
    expect(calls).not.toContain('app.update');
  });
  it('refuses an ADMIN phone too', async () => {
    existingUser = { id: 'a', phone: '+919999900001', role: 'ADMIN', name: 'A' };
    expect((await post()).status).toBe(409);
  });
  it('creates a RIDER for an unclaimed phone', async () => {
    existingUser = null;
    const res = await post();
    expect(res.status).toBe(200);
    expect(calls).toContain('user.create');
  });
  it('refuses an existing CUSTOMER and another restaurant\'s rider', async () => {
    for (const role of ['CUSTOMER', 'RIDER']) {
      existingUser = { id: 'c', phone: '+919999900001', role, name: 'C' };
      expect((await post()).status).toBe(409);
    }
    expect(calls).toEqual([]);
  });
  it('accepts a rider who already belongs to this restaurant without renaming them', async () => {
    existingUser = { id: 'r', phone: '+919999900001', role: 'RIDER', name: 'R' };
    ownProfile = { id: 'rp' };
    expect((await post()).status).toBe(200);
    expect(calls).toEqual(['profile.update', 'birthDate', 'app.update']);
  });
});
