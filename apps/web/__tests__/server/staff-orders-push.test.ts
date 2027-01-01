import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ order: null as any, stamps: new Set<string>(), push: vi.fn(), sms: vi.fn(), email: vi.fn() }));
vi.mock('@/server/db', () => ({ prisma: { branchUser: { findMany: async () => [] }, order: { findUnique: async () => h.order } } }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/safety/staff-alert', () => ({ pushToStaff: h.push }));
vi.mock('@/server/notifications', () => ({ notify: { sms: h.sms, email: h.email } }));
vi.mock('@/server/reviews/review-alerts', () => ({ restaurantEmailRecipients: async () => ['owner@example.test'] }));
vi.mock('@/server/alerts', () => ({
  phoneRecipientsForRestaurant: async () => ['+910000000000'],
  checkAndStamp: async (_t: string, id: string, kind: string) => {
    const skipped = h.stamps.has(id + kind);
    h.stamps.add(id + kind);
    return { skipped };
  },
}));

import { alertUnacceptedOrder, pushNewOrderToStaff } from '@/server/push/staff-orders';

const live = { suspendedAt: null, deletedAt: null };
beforeEach(() => {
  h.stamps.clear();
  h.push.mockReset().mockResolvedValue({ targets: 3, sent: 1 });
  h.sms.mockReset().mockResolvedValue({ ok: false });
  h.email.mockReset().mockResolvedValue({ ok: false });
  h.order = {
    id: 'o1', code: 'FH-1', status: 'RECEIVED',
    branch: {
      id: 'b1', name: 'Main',
      restaurant: {
        id: 'r1', ownerUserId: 'owner',
        members: [{ userId: 'owner', user: live }, { userId: 'cook', user: live }, { userId: 'gone', user: { ...live, suspendedAt: new Date() } }],
        parent: { ownerUserId: 'group-owner', members: [] },
      },
    },
  };
});

describe('restaurant order alerts', () => {
  it('reaches the owner, active team and parent owner once each', async () => {
    await pushNewOrderToStaff('o1');
    expect(h.push.mock.calls[0][0]).toEqual(['owner', 'cook', 'group-owner']);
    expect(h.push.mock.calls[0][1]).toMatchObject({ title: 'New order FH-1', url: '/kitchen' });
  });

  it('repeats the push when the repeat time has passed, but messages only once', async () => {
    await alertUnacceptedOrder('o1', 5);
    await alertUnacceptedOrder('o1', 6);
    expect(h.push).toHaveBeenCalledTimes(1);
    h.stamps.delete('o1staff.order_unaccepted'); // repeat time passed
    await alertUnacceptedOrder('o1', 8);
    expect(h.push).toHaveBeenCalledTimes(2);
    expect(h.sms).toHaveBeenCalledTimes(1);
    expect(h.email).toHaveBeenCalledTimes(1);
  });

  it('stops once the order is accepted, and never throws', async () => {
    h.order.status = 'ACCEPTED';
    await alertUnacceptedOrder('o1', 9);
    expect(h.push).not.toHaveBeenCalled();
    h.order.status = 'RECEIVED';
    await alertUnacceptedOrder('o1', 2000); // forgotten for more than a day
    expect(h.push).not.toHaveBeenCalled();
    h.push.mockRejectedValue(new Error('boom'));
    await expect(pushNewOrderToStaff('o1')).resolves.toEqual({ targets: 0, sent: 0 });
  });
});
