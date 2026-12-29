/** Customer to rider masked call: owner only, active delivery only, no number in the answer. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ order: null as any, logs: [] as any[], recent: [] as any[] }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findUnique: async () => m.order },
    callLog: {
      findMany: async () => m.recent,
      create: async ({ data }: any) => { m.logs.push(data); return { id: 'cl1' }; },
      update: async () => ({}),
    },
  },
}));

import { requestRiderCall } from '@/server/telephony/masked-call';

const RIDER = '+919800000001';
const CUSTOMER = '+919800000002';
const provider = { name: 'fake', connectCall: vi.fn(async () => ({ ok: true, providerCallSid: 'p1', status: 'QUEUED' })) } as any;
const run = (over = {}) => requestRiderCall({ userId: 'c1', orderId: 'o1', provider, ...over });

beforeEach(() => {
  m.logs = []; m.recent = [];
  m.order = {
    id: 'o1', status: 'OUT_FOR_DELIVERY', customerId: 'c1', customer: { phone: CUSTOMER, isTestAccount: false },
    assignment: { id: 'a1', status: 'PICKED_UP', riderId: 'r1', rider: { user: { phone: RIDER, isTestAccount: false } } },
  };
});

describe('requestRiderCall', () => {
  it('refuses strangers, closed orders, too many calls and missing telephony', async () => {
    expect(await run({ userId: 'other' })).toMatchObject({ status: 404 });
    expect(await run({ provider: null })).toMatchObject({ status: 503 });
    m.recent = Array.from({ length: 50 }, () => ({ createdAt: new Date() }));
    expect(await run()).toMatchObject({ status: 429 });
    m.order.status = 'DELIVERED';
    expect(await run()).toMatchObject({ status: 409 });
    expect(m.logs).toEqual([]);
  });
  it('logs the call as customer to rider and never returns a number', async () => {
    const r = await run();
    expect(m.logs[0]).toMatchObject({ direction: 'CUSTOMER_TO_RIDER', assignmentId: 'a1' });
    expect(provider.connectCall).toHaveBeenCalledWith(expect.objectContaining({ from: CUSTOMER, to: RIDER }));
    expect(JSON.stringify(r)).not.toMatch(/98000000/);
  });
});
