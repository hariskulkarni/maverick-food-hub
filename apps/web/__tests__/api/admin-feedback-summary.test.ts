/** Restaurant feedback: totals cover the whole range, and nothing tells the restaurant the delivery ratings. */
import { expect, it, vi } from 'vitest';

const findMany = vi.hoisted(() => vi.fn());
vi.mock('@/server/db', () => ({ prisma: { orderFeedback: { findMany } } }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/server/tenancy', () => ({ requireRestaurant: async () => ({ id: 'r1' }) }));
import { GET } from '@/app/api/admin/feedback/route';

it('counts past the listed rows and hides the delivery ratings', async () => {
  const all = Array.from({ length: 250 }, (_, i) => ({ id: `f${i}`, orderId: `o${i}`, foodRating: 4, deliveryRating: 1, overallRating: null, issueTags: [], createdAt: new Date() }));
  findMany.mockImplementation(async ({ take }: { take?: number }) => all.slice(0, take));
  const url = new URL('http://x/api/admin/feedback?lowOnly=1');
  const body = await (await GET({ nextUrl: url } as never)).json();
  expect(body.rows).toHaveLength(100);
  expect(body.summary).toMatchObject({ count: 250, foodCount: 250, overallCount: 0, avgFood: 4 });
  expect(JSON.stringify(body.summary)).not.toMatch(/delivery/i);
  expect(JSON.stringify(findMany.mock.calls.map(([q]) => q.where))).not.toContain('deliveryRating');
});
