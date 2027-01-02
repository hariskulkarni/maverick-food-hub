/** Real-PostgreSQL proof: the alert feed stays inside a restaurant, and a phone stops getting pushes with its sign-in. */
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { GET } from '@/app/api/app/admin/alerts/route';
import { DELETE, POST } from '@/app/api/app/admin/alerts/device/route';
import { revokeAllSessions } from '@/server/platform-user-admin';
import { sendToStaffDevices } from '@/server/push/staff-devices';
import { startSession } from '@/server/sessions';
import { makeAccount, prisma, uid } from './fixtures';

let sent: string[] = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sent.push(...body.map((m: any) => m.to));
    return Response.json({ data: body.map(() => ({ status: 'ok', id: uid() })) });
  });
});
const order = (acc: Awaited<ReturnType<typeof makeAccount>>, status: 'RECEIVED' | 'ACCEPTED' = 'RECEIVED') =>
  prisma.order.create({ data: { code: `ORD-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status, subtotal: 100, total: 100, paymentMethod: 'COD' } });
const keys = async () => (await (await GET(new Request('http://x/api/app/admin/alerts') as any)).json()).alerts.map((a: any) => a.key).sort();
const signIn = async (id: string, role: string) => {
  const sid = (await startSession(id, { userAgent: 'FlavrlyAdmin/1 (Android)' }))!;
  h.session = { sid, user: { id, role } };
  return sid;
};
const register = async () => {
  const token = `ExponentPushToken[${uid()}]`;
  const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ token, platform: 'android' }) }) as any);
  expect(res.status).toBe(200);
  return token;
};
const push = (id: string) => sendToStaffDevices(id, { title: 'New order', body: 'x', tag: 'order-1' });

it('an admin gets waiting orders of their own restaurant only', async () => {
  const [a, b] = [await makeAccount(), await makeAccount()];
  const [mine] = [await order(a), await order(a, 'ACCEPTED'), await order(b)];
  await signIn(a.restaurant.ownerUserId, 'ADMIN');
  expect(await keys()).toEqual([`order-${mine.id}`]);
  await prisma.orderEscalation.create({ data: { orderId: mine.id, type: 'ORDER_NOT_ACCEPTED', severity: 'MEDIUM', message: 'x' } });
  expect(await keys()).toEqual([`late-${mine.id}`, `order-${mine.id}`]);
  await prisma.order.update({ where: { id: mine.id }, data: { status: 'ACCEPTED' } });
  expect(await keys()).toEqual([]);
});

it('a phone is removed when its sign-in is ended, its account suspended, or on request', async () => {
  const id = (await makeAccount()).restaurant.ownerUserId;
  const count = () => prisma.staffDevice.count({ where: { userId: id } });

  await signIn(id, 'ADMIN');
  const first = await register();
  expect(await push(id)).toBe(1);
  expect(sent).toEqual([first]);

  await signIn(id, 'ADMIN'); // a second phone ends the first
  const second = await register();
  expect(await count()).toBe(1);
  await push(id);
  expect(sent).toEqual([first, second]);

  await revokeAllSessions(prisma, id, 'admin_signout');
  expect(await push(id)).toBe(0);
  expect(await count()).toBe(0);

  await signIn(id, 'ADMIN');
  await register();
  await prisma.user.update({ where: { id }, data: { suspendedAt: new Date() } });
  expect(await push(id)).toBe(0);
  expect(await count()).toBe(0);

  await prisma.user.update({ where: { id }, data: { suspendedAt: null } });
  await signIn(id, 'ADMIN');
  await register();
  expect((await DELETE()).status).toBe(200);
  expect(await count()).toBe(0);
  expect(sent).toHaveLength(2);
});

it('has row security', async () => {
  const rows = await prisma.$queryRaw<{ on: boolean }[]>`SELECT relrowsecurity AS on FROM pg_class WHERE relname = 'StaffDevice'`;
  expect(rows).toEqual([{ on: true }]);
});
