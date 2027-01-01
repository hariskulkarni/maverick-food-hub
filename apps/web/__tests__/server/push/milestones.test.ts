import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  sendWebPush: vi.fn(),
  prisma: { webPushSubscription: { count: vi.fn() } }
}));
vi.mock('@/server/push/webpush', () => ({ sendWebPush: h.sendWebPush }));
vi.mock('@/server/db', () => ({ prisma: h.prisma }));

import { pushOrderMilestone, MILESTONE_STATUSES } from '@/server/push/milestones';

beforeEach(() => {
  h.sendWebPush.mockReset().mockResolvedValue(undefined);
  h.prisma.webPushSubscription.count.mockReset();
});

describe('pushOrderMilestone', () => {
  it('maps the customer milestones', () => {
    expect([...MILESTONE_STATUSES].sort()).toEqual(
      ['ACCEPTED', 'CANCELLED_BY_ADMIN', 'CANCELLED_BY_RESTAURANT', 'CUSTOMER_UNREACHABLE', 'DELIVERED', 'DELIVERY_FAILED', 'OUT_FOR_DELIVERY', 'PREPARING', 'READY', 'REFUNDED', 'REFUND_INITIATED', 'RIDER_REACHED_CUSTOMER'].sort()
    );
  });

  it.each(['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'RIDER_REACHED_CUSTOMER', 'CUSTOMER_UNREACHABLE', 'DELIVERY_FAILED', 'DELIVERED'])(
    'sends web push for %s when the user has a subscription',
    async (status) => {
      h.prisma.webPushSubscription.count.mockResolvedValue(1);
      await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status });
      expect(h.sendWebPush).toHaveBeenCalledTimes(1);
      const [uid, payload] = h.sendWebPush.mock.calls[0];
      expect(uid).toBe('u1');
      expect(payload.url).toBe('/orders/o1');
      expect(payload.tag).toBe('order-o1');
      expect(payload.body).toContain('FL-1');
    }
  );

  it('the accepted message says when the food is ready, in India time', async () => {
    h.prisma.webPushSubscription.count.mockResolvedValue(1);
    const readyAt = new Date('2026-12-28T14:15:00Z');
    await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'ACCEPTED', readyAt });
    await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'DELIVERED', readyAt });
    expect(h.sendWebPush.mock.calls[0][1].body).toMatch(/Food ready around 7:45\spm\./);
    expect(h.sendWebPush.mock.calls[1][1].body).not.toContain('ready');
  });

  it('a cancellation promises no refund; a refund that was sent has its own notice', async () => {
    h.prisma.webPushSubscription.count.mockResolvedValue(1);
    for (const status of ['CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN', 'REFUNDED']) {
      await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status });
    }
    const [byRestaurant, byAdmin, refunded] = h.sendWebPush.mock.calls.map((c) => c[1]);
    expect(`${byRestaurant.body} ${byAdmin.body}`).not.toMatch(/refund/i);
    expect(refunded).toMatchObject({ title: 'Refunded', tag: 'refund-o1' });
  });

  it('does not send for a user without a subscription', async () => {
    h.prisma.webPushSubscription.count.mockResolvedValue(0);
    await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'DELIVERED' });
    expect(h.sendWebPush).not.toHaveBeenCalled();
  });

  it('"ready" goes to pickup and dine-in customers, never to delivery customers', async () => {
    h.prisma.webPushSubscription.count.mockResolvedValue(1);
    await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'READY' });
    expect(h.sendWebPush).not.toHaveBeenCalled();
    for (const fulfillmentType of ['PICKUP', 'DINE_IN']) await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType, status: 'READY' });
    expect(h.sendWebPush).toHaveBeenCalledTimes(2);
  });

  it('ignores non-milestone statuses without touching the db', async () => {
    await pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'PICKED_UP' });
    expect(h.prisma.webPushSubscription.count).not.toHaveBeenCalled();
    expect(h.sendWebPush).not.toHaveBeenCalled();
  });

  it('never throws when sendWebPush fails', async () => {
    h.prisma.webPushSubscription.count.mockResolvedValue(1);
    h.sendWebPush.mockRejectedValue(new Error('boom'));
    await expect(
      pushOrderMilestone({ orderId: 'o1', code: 'FL-1', customerId: 'u1', fulfillmentType: 'DELIVERY', status: 'PREPARING' })
    ).resolves.toBeUndefined();
  });
});
