/** Admin Assist handles daily work; money and account changes stay with a super admin. */
import { it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ role: '' }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: m.role } }) }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
// Every lookup finds nothing: a caller who is let in gets 404, a refused one 403.
vi.mock('@/server/db', () => ({ prisma: new Proxy({}, { get: () => ({ findUnique: async () => null, findFirst: async () => null }) }) }));

import { PATCH as referral } from '@/app/api/platform/rider-referrals/[id]/route';
import { GET as readOrder, POST as changeOrder } from '@/app/api/platform/orders/[id]/route';
import { PATCH as changeRestaurant, DELETE as deleteRestaurant } from '@/app/api/platform/restaurants/[id]/route';

const call = async (role: string, handler: any, body: object = {}) => {
  m.role = role;
  const req = new Request('https://x.test/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return (await handler(req, { params: Promise.resolve({ id: 'x' }) })).status;
};

it('Admin Assist opens an order and moves a referral on', async () => {
  expect(await call('ADMIN_ASSIST', readOrder)).toBe(404);
  expect(await call('ADMIN_ASSIST', referral, { status: 'QUALIFIED' })).toBe(404);
});
it('Admin Assist cannot pay or change a bonus, change an order, or change or delete a restaurant', async () => {
  expect(await call('ADMIN_ASSIST', referral, { status: 'REWARDED' })).toBe(403);
  expect(await call('ADMIN_ASSIST', referral, { status: 'QUALIFIED', bonusAmount: 5000 })).toBe(403);
  for (const h of [changeOrder, changeRestaurant, deleteRestaurant]) expect(await call('ADMIN_ASSIST', h)).toBe(403);
});
it('a super admin can pay a bonus; a restaurant admin gets nothing', async () => {
  expect(await call('SUPER_ADMIN', referral, { status: 'REWARDED' })).toBe(404);
  for (const h of [referral, readOrder]) expect(await call('ADMIN', h, { status: 'QUALIFIED' })).toBe(403);
});
