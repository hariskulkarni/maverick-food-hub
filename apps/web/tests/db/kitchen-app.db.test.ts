/** The Flavrly Kitchen app against real Postgres: tablets that share one login, what ends them, and what they ring for. */
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import argon2 from 'argon2';
import { OrderStatus, type Role } from '@prisma/client';
import { makeAccount, prisma, uid } from './fixtures';

const h = vi.hoisted(() => ({ session: null as unknown }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { NextRequest } from 'next/server';
import { GET as alerts } from '@/app/api/app/kitchen/alerts/route';
import { GET as dishes } from '@/app/api/app/kitchen/dishes/route';
import { GET as recent } from '@/app/api/app/kitchen/recent/route';
import { DELETE, POST as save } from '@/app/api/app/kitchen/saved-login/route';
import { GET as who } from '@/app/api/app/kitchen/session/route';
import { POST as changePassword } from '@/app/api/account/change-password/route';
import { DELETE as terminate } from '@/app/api/customer/sessions/[id]/route';
import { POST as terminateOthers } from '@/app/api/customer/sessions/terminate-others/route';
import { maybeAutoAccept, transitionOrder } from '@/server/orders';
import { adminResetPassword, adminResetTotp, adminSetRole, adminSetSuspended, adminSignOut } from '@/server/platform-user-admin';
import { enableSavedLogin, endSavedLogin, exchangeSavedLogin } from '@/server/saved-login';
import { isSessionActive, KITCHEN_APP_CLIENT, KITCHEN_SESSION_CAP, listSessions, revokeSession, startSession } from '@/server/sessions';

const APP = { userAgent: 'FlavrlyKitchen/1.0.0 (Android 15; Tablet)', ipAddress: '203.0.113.7' };
const WEB = { userAgent: 'Mozilla/5.0', ipAddress: '203.0.113.7' };
const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);
const token = () => randomBytes(32).toString('base64url');
const PASSWORD = 'correct-horse-battery';
const boss = async () => ({ id: (await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: `boss-${uid()}@example.test` } })).id });
const login = async (role: Role = 'KITCHEN') =>
  (await prisma.user.create({ data: { role, email: `kit-${uid()}@example.test`, totpEnabledAt: ago(100 * DAY), passwordHash: await argon2.hash(PASSWORD) } })).id;
const live = (id: string, sids: (string | null)[]) => Promise.all(sids.map((s) => isSessionActive(id, s)));
const seen = (sid: string, ms: number) => prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: ago(ms) } });
async function tablet(id: string) {
  const sid = (await startSession(id, APP))!;
  const saved = token();
  expect(await enableSavedLogin(sid, saved, APP, KITCHEN_APP_CLIENT)).toBe(true);
  return { sid, saved };
}
const swap = (saved: string, next = token()) => exchangeSavedLogin(saved, next, APP);

describe('tablets of one login', () => {
  it('live side by side up to the cap, browsers included; then the one unused for longest goes', async () => {
    const id = await login();
    const sids: string[] = [];
    for (let i = 0; i < KITCHEN_SESSION_CAP; i++) sids.push((await startSession(id, i % 2 ? WEB : APP))!);
    expect(await live(id, sids)).toEqual(sids.map(() => true));
    for (const [i, sid] of sids.entries()) await seen(sid, (i === 2 ? 60 : 5 + i) * 60_000);
    const sixth = await startSession(id, APP);
    expect(await live(id, [...sids, sixth])).toEqual([true, true, false, true, true, true]);
    for (const [i, sid] of sids.entries()) await seen(sid, (i === 1 ? 60 : 5 + i) * 60_000);
    expect(await startSession(id, WEB)).toBeTruthy(); // a browser counts the same
    expect(await live(id, [...sids, sixth])).toEqual([true, false, false, true, true, true]);
  });

  it('many sign-ins at the same moment never pass the cap, and no two share a sign-in time', async () => {
    const id = await login();
    await Promise.all(Array.from({ length: 9 }, () => startSession(id, APP)));
    const rows = await prisma.userSession.findMany({ where: { userId: id } });
    expect(rows.filter((r) => !r.revokedAt)).toHaveLength(KITCHEN_SESSION_CAP);
    expect(new Set(rows.map((r) => +r.signedInAt!)).size).toBe(rows.length);
  });

  it('a tablet whose 90 days are over takes no place from another', async () => {
    const id = await login();
    const sids: string[] = [];
    for (let i = 0; i < KITCHEN_SESSION_CAP; i++) sids.push((await startSession(id, APP))!);
    await prisma.userSession.update({ where: { id: sids[0] }, data: { signedInAt: ago(91 * DAY) } });
    for (const sid of sids.slice(1)) await seen(sid, 60_000 * 90);
    const next = await startSession(id, APP);
    expect(await live(id, [...sids, next])).toEqual([false, true, true, true, true, true]);
  });

  it('only a kitchen login becomes a tablet, and one that got another role is no browser session either', async () => {
    const admin = await login('ADMIN');
    const sid = (await startSession(admin, APP))!;
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: sid } })).client).toBeNull();
    const id = await login();
    const t = await tablet(id);
    await prisma.user.update({ where: { id }, data: { role: 'ADMIN' } });
    expect(await live(id, [t.sid])).toEqual([false]);
    expect((await swap(t.saved)).ok).toBe(false);
  });

  it('writes the last use once a minute, not at every question', async () => {
    const id = await login();
    const sid = (await startSession(id, APP))!;
    const at = async () => +(await prisma.userSession.findUniqueOrThrow({ where: { id: sid } })).lastSeenAt;
    const recentAt = +(await seen(sid, 20_000)).lastSeenAt;
    await isSessionActive(id, sid);
    await new Promise((r) => setTimeout(r, 200));
    expect(await at()).toBe(recentAt);
    await seen(sid, 120_000);
    await isSessionActive(id, sid);
    await vi.waitFor(async () => expect(Date.now() - (await at())).toBeLessThan(10_000));
  });
});

describe('the saved login of a tablet', () => {
  it('goes on after weeks with the app running, and ends 30 days without use or 90 days after the sign-in', async () => {
    const id = await login();
    const t = await tablet(id);
    await prisma.userSession.update({ where: { id: t.sid }, data: { signedInAt: ago(80 * DAY), createdAt: ago(80 * DAY), usedAt: ago(80 * DAY), lastSeenAt: ago(29 * DAY) } });
    const next = token();
    const r = await swap(t.saved, next);
    expect(r.ok).toBe(true);
    const sid = r.ok ? r.user.sid : '';
    expect(await live(id, [t.sid, sid])).toEqual([false, true]);
    await prisma.userSession.update({ where: { id: sid }, data: { signedInAt: ago(91 * DAY) } });
    expect(await live(id, [sid])).toEqual([false]);
    expect((await swap(next)).ok).toBe(false);
    const idle = await tablet(id);
    await seen(idle.sid, 31 * DAY);
    expect(await live(id, [idle.sid])).toEqual([false]);
    expect((await swap(idle.saved)).ok).toBe(false);
  });

  it('a token used a second time ends that tablet only; the same pair again is a lost answer', async () => {
    const id = await login();
    const [a, b] = [await tablet(id), await tablet(id)];
    const web = await startSession(id, WEB);
    const next = token();
    const first = await swap(a.saved, next);
    const again = await swap(a.saved, next);
    expect(first.ok && again.ok && first.user.sid === again.user.sid).toBe(true);
    expect((await swap(a.saved)).ok).toBe(false); // a copy
    expect(await live(id, [first.ok ? first.user.sid : null, b.sid, web])).toEqual([false, true, true]);
    expect((await swap(next)).ok).toBe(false);
    expect((await swap(b.saved)).ok).toBe(true);
  });

  it('is never stored as it is', async () => {
    const t = await tablet(await login());
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: t.sid } })).savedHash).toMatch(/^(?!.*-)[0-9a-f]{64}$/);
  });

  it('the routes: only for a tablet of the app, and DELETE with the token ends it without a session', async () => {
    const id = await login();
    const post = (body: unknown) => save(new NextRequest('http://x', { method: 'POST', body: JSON.stringify(body) }));
    const as = (sid: string | null, role = 'KITCHEN') => { h.session = sid && { sid, user: { id, role } }; };
    as(null);
    expect((await post({ token: token() })).status).toBe(401);
    as(await startSession(id, WEB));
    expect((await post({ token: token() })).status).toBe(403);
    const sid = (await startSession(id, APP))!;
    as(sid, 'ADMIN');
    expect((await post({ token: token() })).status).toBe(403);
    as(sid);
    expect((await post({ token: 'short' })).status).toBe(400);
    const saved = token();
    expect((await post({ token: saved })).status).toBe(200);
    as(null);
    expect((await DELETE(new NextRequest('http://x', { method: 'DELETE', body: JSON.stringify({ token: saved }) }))).status).toBe(200);
    expect(await live(id, [sid])).toEqual([false]);
  });

  type Two = { id: string; web: string; a: Awaited<ReturnType<typeof tablet>>; b: Awaited<ReturnType<typeof tablet>> };
  const two = async (): Promise<Two> => { const id = await login(); return { id, web: (await startSession(id, WEB))!, a: await tablet(id), b: await tablet(id) }; };
  const me = (p: Two, sid: string) => { h.session = { sid, user: { id: p.id, role: 'KITCHEN' } }; };

  it.each<[string, (p: Two) => Promise<unknown>]>([
    ['a new password, chosen with this login', (p) => {
      me(p, p.a.sid);
      return changePassword(new Request('http://x', { method: 'POST', body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'another-long-password' }) }) as never);
    }],
    ['a password reset', async (p) => adminResetPassword(await boss(), p.id, {})],
    ['an authenticator reset', async (p) => adminResetTotp(await boss(), p.id)],
    ['another role', async (p) => adminSetRole(await boss(), p.id, 'QA')],
    ['suspension, also after it is lifted', async (p) => { const b = await boss(); await adminSetSuspended(b, p.id, true, 'x'); await adminSetSuspended(b, p.id, false, undefined); }],
    ['"sign out everywhere"', async (p) => adminSignOut(await boss(), p.id)],
    ['"sign out everywhere else" in a browser', (p) => { me(p, p.web); return terminateOthers(); }],
  ])('%s ends all tablets', async (_name, end) => {
    const p = await two();
    await end(p);
    expect(await live(p.id, [p.a.sid, p.b.sid])).toEqual([false, false]);
    expect([(await swap(p.a.saved)).ok, (await swap(p.b.saved)).ok]).toEqual([false, false]);
  });

  it.each<[string, (p: Two) => Promise<unknown>]>([
    ['sign-out on the tablet', (p) => revokeSession(p.a.sid, 'logout')],
    ['sign-out with its older token', (p) => endSavedLogin(p.a.saved, APP)],
    ['"End it" in a list that was open before', (p) => { me(p, p.web); return terminate(new Request('http://x') as never, { params: Promise.resolve({ id: p.a.sid }) }); }],
  ])('%s ends that one, also when its saved login went on, and no other', async (_name, end) => {
    const p = await two();
    const next = token();
    const r = await swap(p.a.saved, next);
    await end(p);
    expect(await live(p.id, [r.ok ? r.user.sid : null, p.b.sid, p.web])).toEqual([false, true, true]);
    expect((await swap(next)).ok).toBe(false);
    expect((await swap(p.b.saved)).ok).toBe(true);
  });

  it('the list shows one line for each tablet', async () => {
    const p = await two();
    await swap(p.a.saved);
    const rows = await listSessions(p.id);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.active)).toHaveLength(3);
    expect(rows.filter((r) => r.savedLoginUsedAt)).toHaveLength(2);
  });
});

describe('what it rings for', () => {
  async function kitchen() {
    const acc = await makeAccount();
    const restaurantId = acc.restaurant.id;
    const first = acc.branch.id;
    const second = (await prisma.branch.create({ data: { restaurantId, name: 'Second', slug: `b-${uid()}`, line1: 'x', city: 'Pune', postalCode: '411001' } })).id;
    const user = async (branchId?: string) => {
      const id = await login();
      await prisma.restaurantUser.create({ data: { restaurantId, userId: id, role: 'KITCHEN' } });
      if (branchId) await prisma.branchUser.create({ data: { branchId, userId: id, role: 'KITCHEN' } });
      return id;
    };
    const order = async (branchId = first, status: OrderStatus = 'RECEIVED', more: object = {}) => prisma.order.create({
      data: {
        code: `ORD-${uid()}`, branchId, customerId: acc.customer.id, status, subtotal: 100, total: 100, paymentMethod: 'COD', fulfillmentType: 'PICKUP',
        items: { create: [{ name: 'Dosa', quantity: 2, unitPrice: 50 }, { name: 'Tea', quantity: 1, unitPrice: 0 }] },
        statusEvents: { create: { status } }, ...more,
      },
    });
    return { acc, restaurantId, first, second, user, order };
  }
  const as = async (id: string) => { h.session = { sid: await startSession(id, APP), user: { id, role: 'KITCHEN', name: 'K', email: 'k@example.test' } }; };
  const ask = async (since?: Date | string) => {
    const r = await alerts(new NextRequest(`http://x/api/app/kitchen/alerts${since ? `?since=${encodeURIComponent(since instanceof Date ? since.toISOString() : since)}` : ''}`));
    expect(r.headers.get('cache-control')).toBe('no-store');
    return r.json();
  };
  const ids = (a: { id: string }[]) => a.map((x) => x.id).sort();

  it('every waiting order of its own branches, always all of them, without the customer', async () => {
    const k = await kitchen();
    const [all, one] = [await k.user(), await k.user(k.second)];
    const a = await k.order(k.first, 'RECEIVED', { placedAt: ago(3 * DAY) }); // forgotten, but still on the board
    const b = await k.order(k.second);
    await k.order(k.first, 'ACCEPTED');
    await k.order((await kitchen()).first); // another restaurant
    await as(one);
    expect(ids((await ask()).waiting)).toEqual([b.id]);
    await as(all);
    const r = await ask();
    expect(r.waiting.map((o: { id: string }) => o.id)).toEqual([a.id, b.id]);
    expect(r.waiting[1]).toEqual({ id: b.id, number: b.code, type: 'PICKUP', items: 3, placedAt: b.placedAt.toISOString(), branch: 'Second' });
    expect(ids((await ask(r.cursor)).waiting)).toEqual(ids([a, b]));
    expect(r.settings.sounds.newOrder.on).toBe(true);
    expect(+new Date(r.ends)).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('an online order not before it is paid, and not when it is cancelled unpaid', async () => {
    const k = await kitchen();
    await as(await k.user());
    const [paid, unpaid] = [await k.order(k.first, 'PAYMENT_PENDING'), await k.order(k.first, 'PAYMENT_PENDING')];
    const start = new Date();
    expect((await ask()).waiting).toEqual([]);
    await transitionOrder(unpaid.id, 'CANCELLED_BY_CUSTOMER', {});
    await transitionOrder(paid.id, 'RECEIVED', {});
    const r = await ask(start);
    expect(ids(r.waiting)).toEqual([paid.id]);
    expect(r.events).toEqual([]);
  });

  it('cancelled by somebody else, accepted by nobody, the rider, and late; only for its branches', async () => {
    const k = await kitchen();
    const cook = await k.user(k.second);
    await as(cook);
    const start = new Date();
    const [gone, refused, auto, byHand, rider, late] = await Promise.all(Array.from({ length: 6 }, () => k.order(k.second)));
    const elsewhere = await k.order(k.first);
    await transitionOrder(gone!.id, 'CANCELLED_BY_CUSTOMER', { actorId: k.acc.customer.id });
    await transitionOrder(elsewhere.id, 'CANCELLED_BY_CUSTOMER', { actorId: k.acc.customer.id });
    await transitionOrder(refused!.id, 'CANCELLED_BY_RESTAURANT', { actorId: cook });
    await prisma.restaurant.update({ where: { id: k.restaurantId }, data: { autoAcceptOrders: true } });
    await maybeAutoAccept(auto!.id, k.restaurantId);
    await transitionOrder(byHand!.id, 'ACCEPTED', { actorId: cook });
    await prisma.orderEvent.create({ data: { orderId: rider!.id, type: 'ARRIVED_RESTAURANT', source: 'RIDER' } });
    await transitionOrder(late!.id, 'ACCEPTED', { actorId: cook });
    await prisma.order.update({ where: { id: late!.id }, data: { estimatedReadyAt: ago(1000) } });

    const r = await ask(start);
    const got = Object.fromEntries(r.events.map((e: { kind: string; orderId: string }) => [e.kind, e.orderId]));
    expect(r.events).toHaveLength(4);
    expect(got).toEqual({ cancelled: gone!.id, new: auto!.id, riderArrived: rider!.id, late: late!.id });
    expect(ids(r.waiting)).toEqual([rider!.id]);
    expect(ids((await ask(start)).events)).toEqual(ids(r.events)); // the same ids again
    expect((await ask()).events).toEqual([]);
    expect((await ask('nonsense')).events).toEqual([]);
    // After a night without network nobody is alarmed about the evening before.
    await prisma.orderEvent.updateMany({ where: { orderId: gone!.id }, data: { at: ago(11 * 60_000) } });
    expect((await ask(ago(DAY))).events.map((e: { kind: string }) => e.kind)).not.toContain('cancelled');

    expect(ids((await (await recent()).json()).orders)).toEqual(ids([gone!, refused!]));
    expect(JSON.stringify(r)).not.toContain(k.acc.customer.email);
  });

  it('changed by somebody else while it is cooked, once for each order', async () => {
    const k = await kitchen();
    const cook = await k.user();
    await as(cook);
    const start = new Date();
    const [office, own, done] = [await k.order(k.first, 'PREPARING'), await k.order(k.first, 'PREPARING'), await k.order(k.first, 'DELIVERED')];
    const elsewhere = await k.order((await kitchen()).first, 'PREPARING');
    const change = (entityId: string, actorId: string, action = 'order.prep_time') => prisma.auditLog.create({ data: { action, entityType: 'Order', entityId, actorId } });
    const admin = k.acc.restaurant.ownerUserId;
    await change(office.id, admin);
    for (const o of [done, elsewhere]) await change(o.id, admin);
    await change(own.id, cook);
    await change(office.id, admin, 'order.view');
    const last = await change(office.id, admin, 'order.freebie');
    const r = await ask(start);
    expect(r.events.map((e: { id: string; kind: string; orderId: string; number: string }) => [e.id, e.kind, e.orderId, e.number])).toEqual([[last.id, 'changed', office.id, office.code]]);
  });

  it('60 questions a minute for each tablet, whatever the others do', async () => {
    const k = await kitchen();
    const id = await k.user();
    const sid = [await startSession(id, APP), await startSession(id, APP)];
    const status = async (i: number) => { h.session = { sid: sid[i], user: { id, role: 'KITCHEN' } }; return (await alerts(new NextRequest('http://x/'))).status; };
    for (let i = 0; i < 60; i++) expect(await status(0)).toBe(200);
    expect(await status(0)).toBe(429);
    expect(await status(1)).toBe(200);
  });

  it('kitchen logins only, and the session and dishes of the login’s own branches', async () => {
    const k = await kitchen();
    for (const branchId of [k.first, k.second]) {
      const c = await prisma.category.create({ data: { branchId, name: 'Food', slug: `c-${uid()}` } });
      await prisma.menuItem.create({ data: { branchId, categoryId: c.id, name: `Dish ${branchId}`, slug: `d-${uid()}`, price: 10 } });
    }
    await as(await k.user(k.second));
    expect(await (await who()).json()).toMatchObject({ name: 'K', restaurants: [{ id: k.restaurantId, branches: [{ id: k.second, name: 'Second' }] }], settings: { sounds: { volume: 100 } }, ends: expect.any(String) });
    expect((await (await dishes()).json()).items).toMatchObject([{ name: `Dish ${k.second}`, category: 'Food', branch: 'Second', isAvailable: true }]);
    const routes = [who, dishes, recent, () => alerts(new NextRequest('http://x/'))];
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'RIDER', 'CUSTOMER']) {
      h.session = { sid: 's', user: { id: k.acc.restaurant.ownerUserId, role } };
      for (const r of routes) expect((await r()).status, role).toBe(403);
    }
    h.session = null;
    for (const r of routes) expect((await r()).status).toBe(401);
    // A login without a restaurant that is open for work.
    await as(await login());
    expect((await who()).status).toBe(403);
  });
});
