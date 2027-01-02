import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ order: { findUnique: vi.fn() }, branch: { findUnique: vi.fn() }, restaurant: { findUnique: vi.fn() } }));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { changed, topicsOf, watchOrderEvents } from '@/server/changes';
import { bus, publish, type RealtimeEvent } from '@/server/realtime';

const heard: { channel: string; e: RealtimeEvent }[] = [];
const hear = (channel: string) => bus.on(channel, (e) => heard.push({ channel, e }));
const topics = (channel: string) => heard.filter((h) => h.channel === channel).map((h) => (h.e as { topic: string }).topic).sort();

beforeEach(() => {
  vi.useFakeTimers();
  bus.removeAllListeners();
  heard.length = 0;
  watchOrderEvents();
  hear('platform:changes');
  hear('group:root:changes');
  hear('group:other:changes');
  db.order.findUnique.mockResolvedValue({ branch: { restaurantId: 'child' } });
  db.branch.findUnique.mockResolvedValue({ restaurantId: 'child' });
  db.restaurant.findUnique.mockResolvedValue({ id: 'child', parentId: 'root' });
});
afterEach(() => { vi.useRealTimers(); bus.removeAllListeners(); });
const pass = () => vi.advanceTimersByTimeAsync(300);

describe('change feed', () => {
  it('tells the platform and the restaurant group once about one order action, however many channels it used', async () => {
    const event = { kind: 'status', orderId: 'o1', status: 'ACCEPTED', at: 'now' } as const;
    for (const c of ['order:o1', 'branch:b1:orders', 'group:root:orders']) publish(c, event);
    await pass();
    for (const c of ['platform:changes', 'group:root:changes']) expect(topics(c)).toEqual(['orders', 'riders']);
    expect(topics('group:other:changes')).toEqual([]);
  });

  it('says only what kind of thing changed', async () => {
    publish('branch:b1:orders', { kind: 'phone-order.updated', id: 'p1', branchId: 'b1' });
    await pass();
    expect(topics('group:root:changes')).toEqual(['orders', 'phone']);
    for (const { e } of heard) expect(Object.keys(e).sort()).toEqual(['at', 'kind', 'topic']);
  });

  it('stays silent about positions, and does not answer its own events', async () => {
    publish('platform:riders', { kind: 'rider:position', riderId: 'r', lat: 1, lng: 1, orderId: 'o1', at: 'now' });
    publish('order:o1', { kind: 'location', orderId: 'o1', lat: 1, lng: 1, at: 'now' });
    changed('support');
    await pass();
    await pass();
    expect(heard).toHaveLength(1);
    expect(topics('platform:changes')).toEqual(['support']);
  });

  it('never fails the change it follows', async () => {
    db.order.findUnique.mockRejectedValue(new Error('down'));
    expect(() => changed('money', { orderId: 'o1' })).not.toThrow();
    await pass();
    expect(topics('platform:changes')).toEqual(['money']);
  });

  it('reads the topic from the name of a staff action', () => {
    expect(topicsOf('kyc.approve')).toEqual(['approvals', 'riders']);
    expect(topicsOf('rider.support.reply')).toEqual(['support']);
    expect(topicsOf('rider.payout.settle')).toEqual(['money']);
    expect(topicsOf('rider.sos.resolve')).toEqual(['riders']);
    expect(topicsOf('menu.bulk_toggle')).toEqual(['menu']);
    expect(topicsOf('order.refund')).toEqual(['money', 'orders']);
    for (const silent of ['rider.trail.view', 'rider.device_history.view', 'phone_order.caller_lookup', 'auth.login.success', 'data.export']) expect(topicsOf(silent)).toEqual([]);
  });
});
