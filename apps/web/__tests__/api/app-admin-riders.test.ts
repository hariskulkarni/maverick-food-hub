/** The staff app's rider routes: who gets in, whose riders are asked for, and what is never sent. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  calls: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/training/service', () => ({ requiredGapsForUsers: async () => new Map([['u-r1', [{ title: 'Road safety', overdue: true }]]]) }));
vi.mock('@/server/platform-settings', () => ({ getRiderKycGate: async () => true }));
vi.mock('@/server/eligible-riders', () => ({ eligibleRiders: async () => [{ riderId: 'r1', riderName: 'Ravi' }] }));
/** As the database does: a column that was not selected is not in the row. */
function only(row: any, select?: any): any {
  if (Array.isArray(row)) return row.map((r) => only(r, select));
  if (!select || !row || typeof row !== 'object') return row;
  return Object.fromEntries(Object.keys(select).filter((k) => k in row).map((k) => [k, only(row[k], select[k]?.select)]));
}
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.calls.push({ model, op, args });
        const row = h.rows[`${model}.${op}`];
        if (row !== undefined) return only(typeof row === 'function' ? row(args) : row, args?.select);
        return op === 'findMany' || op === 'groupBy' ? [] : op === 'count' ? 0 : null;
      },
    }),
  }),
}));

import { GET as live } from '@/app/api/app/admin/riders/live/route';
import { GET as roster } from '@/app/api/app/admin/riders/roster/route';
import { GET as platformLive } from '@/app/api/app/admin/riders/platform/live/route';
import { GET as directory } from '@/app/api/app/admin/riders/platform/route';
import { GET as one } from '@/app/api/app/admin/riders/platform/[id]/route';
import { GET as candidates } from '@/app/api/app/admin/riders/platform/candidates/route';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import { GET as restaurantList } from '@/app/api/admin/orders/[id]/suggest-riders/route';

const as = (role: string | null) => { h.user = role ? { id: 'u1', role } : null; };
const ask = (q = '') => candidates(new NextRequest(`http://x/api${q}`));
const rider = (id = 'r1') => one(new NextRequest('http://x/api'), { params: Promise.resolve({ id }) });
const wheres = (model: string, op = 'findMany') => h.calls.filter((c) => c.model === model && c.op === op).map((c) => c.args.where);

const mine = { id: 'mine', name: 'Mine', status: 'ACTIVE', approvedAt: new Date(), parentId: null, riderDispatchMode: 'DEDICATED_FIRST', fleetFallbackMinutes: 7, ownerUserId: 'u1', slug: 'mine', children: [], branches: [] };
const profile = {
  id: 'r1', vehicleType: 'BIKE', vehicleNumber: null, isOnline: false, currentLat: 16.3, currentLng: 80.4, currentLoad: 0, rating: 5, totalDeliveries: 3,
  totalEarnings: 900, totalTips: 0, approvedAt: new Date(), pausedAt: null, _count: { assignments: 0 }, branch: null,
  user: { id: 'u-r1', name: 'Ravi', phone: '+910000000000', createdAt: new Date(), suspendedAt: null, suspendedReason: 'private note', deletedAt: null, isTestAccount: false },
};

beforeEach(() => { h.calls.length = 0; h.rows = {}; as(null); });

describe('who gets in', () => {
  it('nobody without a session', async () => {
    for (const r of [live(), roster(), platformLive(), directory(), rider(), ask('?orderId=o1')]) expect((await r).status).toBe(401);
    expect(h.calls).toEqual([]);
  });

  it.each(['KITCHEN', 'RIDER', 'CUSTOMER', 'ADMIN', 'DEVELOPER', 'QA', 'GUEST'])('%s does not reach the platform routes', async (role) => {
    as(role);
    for (const r of [platformLive(), directory(), rider(), ask('?orderId=o1')]) expect((await r).status).toBe(403);
    expect(h.calls).toEqual([]);
  });

  it.each(['SUPER_ADMIN', 'ADMIN_ASSIST', 'RIDER', 'CUSTOMER'])('%s does not reach the restaurant routes', async (role) => {
    as(role);
    for (const r of [live(), roster()]) expect((await r).status).toBe(403);
  });

  it('a kitchen member of the restaurant is refused too', async () => {
    as('KITCHEN');
    h.rows['restaurantUser.findMany'] = [{ restaurantId: 'mine', role: 'KITCHEN', restaurant: { ...mine, ownerUserId: 'u2' } }];
    for (const r of [live(), roster()]) expect((await r).status).toBeGreaterThanOrEqual(403);
  });

  it('only a super admin gets riders to move an order to', async () => {
    as('ADMIN_ASSIST');
    expect((await ask('?orderId=o1')).status).toBe(403);
    as('SUPER_ADMIN');
    expect((await ask('?orderId=o1')).status).toBe(404);
    expect((await ask()).status).toBe(404);
    h.rows['order.findUnique'] = { id: 'o1' };
    expect(await (await ask('?orderId=o1')).json()).toEqual([{ riderId: 'r1', riderName: 'Ravi' }]);
  });

  it('the Reassign dialog of /platform/live asks a route that lets a super admin in', async () => {
    const dialog = readFileSync('src/components/live-tracking/reassign-modal.tsx', 'utf8');
    const asked = /fetch\(`([^`]+)`, \{ cache/.exec(dialog)![1]!.replace('${orderId}', 'o1');
    expect(asked).toBe('/api/app/admin/riders/platform/candidates?orderId=o1');
    as('SUPER_ADMIN');
    h.rows['order.findUnique'] = { id: 'o1', branchId: 'b1' };
    expect((await candidates(new NextRequest(`http://x${asked}`))).status).toBe(200);
    // The restaurant's own list stays closed to everyone but that restaurant.
    expect((await restaurantList(new NextRequest('http://x/api'), { params: Promise.resolve({ id: 'o1' }) })).status).toBeGreaterThanOrEqual(403);
  });
});

describe('a restaurant asks only for its own', () => {
  beforeEach(() => {
    as('ADMIN');
    h.rows['restaurant.findMany'] = ({ where }: any) => (where?.ownerUserId === 'u1' || where?.id === 'mine' ? [mine] : []);
    h.rows['restaurant.findUnique'] = mine;
    h.rows['branch.findMany'] = [{ id: 'b1', name: 'Main', latitude: 16.3, longitude: 80.4, restaurantId: 'mine', restaurant: { name: 'Mine' } }, { id: 'b2', name: 'No place', latitude: null, longitude: null, restaurantId: 'mine', restaurant: { name: 'Mine' } }];
  });

  it('roster: riders and asked numbers of this restaurant, with the dispatch mode', async () => {
    h.rows['riderProfile.findMany'] = ({ where }: any) => (where.riderType === 'DEDICATED' ? [{ ...profile, dedicatedRestaurantId: 'mine' }] : []);
    // Newest first; 0000 is the rider who said yes.
    h.rows['auditLog.findMany'] = [['0099', 2], ['0000', 2], ['0099', 1]].map(([ending, d]) => ({ after: { ending }, createdAt: new Date(`2027-01-0${d}T10:00:00Z`) }));
    const res = await roster();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ isGroup: false, asked: [{ ending: '0099', at: '2027-01-02T10:00:00.000Z' }], riders: [{ id: 'r1', name: 'Ravi', own: true }], dispatch: { riderDispatchMode: 'DEDICATED_FIRST', fleetFallbackMinutes: 7 } });
    // Never from the riders who were asked: that would show which numbers belong to a rider.
    expect(wheres('riderProfile')).toEqual([{ riderType: 'DEDICATED', dedicatedRestaurantId: { in: ['mine'] } }]);
    expect(wheres('auditLog')).toEqual([{ action: 'rider.dedicated.ask', restaurantId: { in: ['mine'] }, createdAt: { gt: expect.any(Date) } }]);
  });

  it('live: the orders of its branches, and a pin only for a branch on the map', async () => {
    const res = await live();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ branches: [{ id: 'b1', name: 'Main', lat: 16.3, lng: 80.4 }], waitingOrders: [] });
    expect(body.branches).toHaveLength(1);
    expect(Math.abs(body.now - Date.now())).toBeLessThan(60_000);
    expect(wheres('order')).toEqual([expect.objectContaining({ branchId: { in: ['b1', 'b2'] } })]);
    expect(wheres('deliveryZone')).toEqual([{ isActive: true, type: { not: 'PINCODE' }, branchId: { in: ['b1', 'b2'] } }]);
    expect(body.zones).toEqual([]);
  });
});

it('the platform map gets the zones of every active branch', async () => {
  as('ADMIN_ASSIST');
  const zone = { id: 'z1', name: 'Town', branchId: 'b1', type: 'CIRCLE', polygon: null, centerLat: 16.3, centerLng: 80.4, radiusKm: 3 };
  h.rows['deliveryZone.findMany'] = [zone];
  expect((await (await platformLive()).json()).zones).toEqual([zone]);
  expect(wheres('deliveryZone')).toEqual([{ isActive: true, type: { not: 'PINCODE' }, branch: { isActive: true } }]);
});

describe('the platform directory', () => {
  const application = { id: 'a1', name: 'Sita', phone: '+910000000001', vehicleType: 'BIKE', vehicleNumber: null, preferredZone: null, notes: null, restaurant: null, agreementVersion: null, agreementAt: null, createdAt: new Date(), dateOfBirth: new Date('1999-04-02'), reviewedById: 'x' };
  beforeEach(() => {
    h.rows['riderProfile.findMany'] = [profile];
    h.rows['riderProfile.findUnique'] = { ...profile, kycDocuments: [] };
    h.rows['riderApplication.findMany'] = [application];
  });

  it('never says where an off-duty rider is, or what anyone earned', async () => {
    as('SUPER_ADMIN');
    for (const res of [await directory(), await rider()]) {
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain('Ravi');
      expect(text).not.toMatch(/currentLat|currentLng|16\.3|80\.4|arnings|_count/);
    }
  });

  it('shows the training gap, no rating before the first one, and the birth date only to who decides', async () => {
    as('SUPER_ADMIN');
    const full = await (await directory()).json();
    expect(full.riders[0]).toMatchObject({ active: true, rating: null, training: { missing: 1, overdue: 1, titles: ['Road safety'] } });
    expect(full.applications[0].dateOfBirth).toBe('1999-04-02');
    as('ADMIN_ASSIST');
    expect((await (await directory()).json()).applications[0]).not.toHaveProperty('dateOfBirth');
  });

  it('papers, work history and the reason of a pause are for a super admin', async () => {
    as('SUPER_ADMIN');
    expect(await (await rider()).json()).toMatchObject({ documentsOk: false, kycDocuments: [], suspendedReason: 'private note', deliveredToday: 0, paused: false });
    as('ADMIN_ASSIST');
    const res = await rider();
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toMatch(/private note|documentsOk|suspendedReason|recent|deliveredToday/);
    expect(h.calls.filter((c) => c.model === 'riderProfile' && c.op === 'findUnique').at(-1)!.args.select).not.toHaveProperty('kycDocuments');
  });

  it('an unknown rider is 404', async () => {
    as('SUPER_ADMIN');
    h.rows['riderProfile.findUnique'] = null;
    expect((await rider('nobody')).status).toBe(404);
  });
});
