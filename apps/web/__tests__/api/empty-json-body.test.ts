/** SECU-04: a body of `null` or of the wrong type gets a 400, not a server error. */
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

const shop = { id: 'r1', name: 'R' };
const admin = { user: { id: 'a', role: 'ADMIN' } };
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => shop, requireRestaurant: async () => shop }));
vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => admin }));
vi.mock('@/server/auth', () => ({ auth: async () => admin }));
vi.mock('@/server/db', () => ({ prisma: { riderConversation: { findUnique: async () => ({ id: 'c1', party: 'ADMIN', restaurantId: 'r1' }) } } }));

import { POST as newMessage } from '@/app/api/admin/messages/route';
import { POST as reply } from '@/app/api/admin/messages/[id]/route';
import { POST as campaign } from '@/app/api/admin/coupon-campaigns/route';
import { PATCH as publish, POST as thresholds } from '@/app/api/admin/reviews/config/route';
import { POST as rejectRider } from '@/app/api/admin/rider-applications/[id]/reject/route';

const at = { params: Promise.resolve({ id: 'c1' }) };
it.each([
  ['messages', newMessage, null], ['a reply', reply, null], ['coupon campaigns', campaign, null],
  ['review answers', thresholds, null], ['review publishing', publish, null], ['a rider application', rejectRider, { reason: 5 }],
] as const)('%s', async (_name, handler, body) => {
  const req = new NextRequest('http://x/r', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  expect((await (handler as (r: NextRequest, c: typeof at) => Promise<Response>)(req, at)).status).toBe(400);
});
