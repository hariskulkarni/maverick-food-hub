/** The rider app 1.5.0 picks its sound by `event`; older apps open the order by `kind` and must go on doing so. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/server/db', () => ({ prisma: { riderProfile: { findUnique: async () => ({ expoPushToken: 'practice-token' }), findMany: async () => [] } } }));
vi.mock('@/server/rider-sourcing', () => ({ targetRidersForNewOrder: async () => [] }));
import { sendAssignmentPush, sendOrderLostPush } from '@/server/rider-push';

const sent = vi.fn(async (_url: string, _init: { body: string }) => Response.json({ data: [] }));
const data = () => JSON.parse(sent.mock.calls[0]![1].body)[0].data;
beforeEach(() => {
  sent.mockClear();
  vi.stubGlobal('fetch', sent);
});

describe('rider push: what it is about', () => {
  it('tells a cancelled order, one that went to another rider and a new one apart', async () => {
    await sendOrderLostPush('r1', 'o1', 'ORD-1', 'closed');
    expect(data()).toEqual({ kind: 'assigned', orderId: 'o1', event: 'cancelled' });
    sent.mockClear();
    await sendOrderLostPush('r1', 'o1', 'ORD-1', 'reassigned');
    expect(data()).toEqual({ kind: 'assigned', orderId: 'o1', event: 'reassigned' });
    sent.mockClear();
    await sendAssignmentPush('r1', 'o1');
    expect(data()).toEqual({ kind: 'assigned', orderId: 'o1' });
  });
});
