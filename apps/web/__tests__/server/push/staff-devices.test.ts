/** Pushes to phones with the admin app: who still gets one, what it says, and when a token goes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as any[], deleted: [] as string[], saved: [] as any[], calls: [] as { url: string; body: any }[], tickets: {} as Record<string, any>, receipts: {} as Record<string, any> }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/db', () => ({
  prisma: {
    webPushSubscription: { findMany: async () => [] },
    staffDevice: {
      findMany: async () => h.rows,
      deleteMany: async ({ where }: any) => { h.deleted.push(...where.id.in); },
      updateMany: async (a: any) => { h.saved.push(a); },
    },
  },
}));

import { sendToStaffDevices, staffPush } from '@/server/push/staff-devices';
import { sendWebPush } from '@/server/push/webpush';

const NOW = Date.now();
const phone = (id: string, over: any = {}) => ({
  id, token: `ExponentPushToken[${id}]`, lang: 'en', sound: 'bell', off: [], ticketId: null, ticketAt: null, watchedAt: null, ...over,
  session: { revokedAt: null, ...over.session }, user: { role: 'ADMIN', suspendedAt: null, deletedAt: null, ...over.user },
});
const order = { title: 'New order FL-1', body: 'Main: tap to accept it.', url: '/kitchen', tag: 'order-o1' };
const sent = () => h.calls.filter((c) => c.url.endsWith('/send')).flatMap((c) => c.body);

beforeEach(() => {
  Object.assign(h, { rows: [], deleted: [], saved: [], calls: [], tickets: {}, receipts: {} });
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    h.calls.push({ url, body });
    return Response.json({ data: url.endsWith('/send') ? body.map((m: any) => h.tickets[m.to] ?? { status: 'ok', id: `t-${m.to}` }) : h.receipts });
  });
});

describe('staff phones', () => {
  it('a browser alert reaches the phone too, on the channel of the chosen sound', async () => {
    h.rows = [phone('a')];
    expect(await sendWebPush('u1', order)).toEqual({ sent: 1 });
    expect(sent()).toMatchObject([{ to: 'ExponentPushToken[a]', title: 'New order FL-1', tag: 'order-o1', channelId: 'orders_bell', data: { key: 'order-o1', kind: 'order', path: '/admin/orders/o1' } }]);
  });

  it('sends nothing after sign-out, suspension or a lost role, and removes the phone', async () => {
    h.rows = [phone('out', { session: { revokedAt: new Date() } }), phone('sus', { user: { suspendedAt: new Date() } }), phone('cook', { user: { role: 'KITCHEN' } })];
    expect(await sendToStaffDevices('u1', order)).toBe(0);
    expect(sent()).toEqual([]);
    expect(h.deleted.sort()).toEqual(['cook', 'out', 'sus']);
  });

  it('leaves the alert to a phone that is asking for it itself, but not one that stopped', async () => {
    h.rows = [phone('on', { watchedAt: new Date(NOW - 10_000) }), phone('stopped', { watchedAt: new Date(NOW - 90_000) })];
    await sendToStaffDevices('u1', order, NOW);
    expect(sent().map((m: any) => m.to)).toEqual(['ExponentPushToken[stopped]']);
    h.calls = [];
    await sendToStaffDevices('u1', { title: 'New support ticket', body: 'Open Support to read and answer it.', tag: 'ticket-1' }, NOW); // the watch does not know tickets
    expect(sent()).toHaveLength(2);
  });

  it('respects a switched-off kind and the language of the app', async () => {
    h.rows = [phone('te', { lang: 'te' }), phone('off', { off: ['order'] })];
    await sendToStaffDevices('u1', order);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].title).toMatch(/[\u0C00-\u0C7F].*FL-1/);
  });

  it('removes a token Expo calls unregistered, at once or in the later receipt', async () => {
    const old = { ticketAt: new Date(NOW - 20 * 60_000) };
    h.rows = [phone('now'), phone('later', { ticketId: 'r1', ...old }), phone('fine', { ticketId: 'r2', ...old }), phone('young', { ticketId: 'r3', ticketAt: new Date(NOW - 60_000) })];
    const gone = { status: 'error', details: { error: 'DeviceNotRegistered' } };
    h.tickets['ExponentPushToken[now]'] = gone;
    h.receipts = { r1: gone, r2: { status: 'ok' } };
    expect(await sendToStaffDevices('u1', order, NOW)).toBe(3);
    expect(h.calls.find((c) => c.url.endsWith('/getReceipts'))!.body.ids).toEqual(['r1', 'r2']);
    expect(h.deleted.sort()).toEqual(['later', 'now']);
    expect(h.saved.map((s) => s.where.id)).not.toContain('young');
  });

  it('never throws', async () => {
    h.rows = [phone('a')];
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    expect(await sendToStaffDevices('u1', order)).toBe(0);
  });
});

describe('text on a lock screen', () => {
  it('has no name, address or email', () => {
    expect(JSON.stringify(staffPush({ title: 'SOS: Ravi Private needs help', body: 'Location shared.', url: '/platform/rider-sos', tag: 'sos-1' }))).not.toContain('Private');
    expect(staffPush({ title: 'Super admin sign-in from a new IP', body: 'a@example.test signed in from 192.0.2.1.', tag: 'signin-1' }).body).toBe('Open the app to see it.');
  });
  it('a late order has its own key and kind', () => {
    expect(staffPush({ title: 'Order FL-1 is still waiting', body: 'x', tag: 'order-o1', kind: 'late' })).toMatchObject({ key: 'late-o1', kind: 'late', path: '/admin/orders/o1' });
  });
});
