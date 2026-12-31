/** The rider was told to take cash, the online payment is confirmed, then the rider confirms the delivery. */
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const row = { id: 'c1', status: 'PENDING_COLLECTION', notes: null as string | null, amountCollected: null as number | null, amountToCollect: 500 };
  const write = async ({ where, data }: any) => {
    if (where.status && where.status !== row.status) return { count: 0 };
    if ('notes' in where && where.notes !== row.notes) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
  };
  return { row, db: { codCollection: { findUnique: async () => ({ ...row }), update: write, updateMany: write } } };
});
vi.mock('@/server/db', () => ({ prisma: h.db }));

import { settleCodCollection } from '@/server/payments/reconcile';
import { markCodCollectedOnDelivery, riderTold, withRiderTold } from '@/server/rider-cod';

beforeEach(() => void Object.assign(h.row, { status: 'PENDING_COLLECTION', notes: null, amountCollected: null }));

it('cash taken before a late online payment stays recorded, and the caller learns of it', async () => {
  h.row.notes = withRiderTold('Gate 2.', 'CASH');
  expect(await settleCodCollection('o1', 500, 'UPI', 'Razorpay')).toEqual({ cashAlreadyTaken: true });
  expect(await settleCodCollection('o1', 500, 'UPI', 'Razorpay')).toEqual({ cashAlreadyTaken: true });
  await markCodCollectedOnDelivery(h.db as never, 'o1');
  expect(h.row).toMatchObject({ status: 'COLLECTED', amountCollected: 500 });
  expect(h.row.notes!.match(/also paid online/g)).toHaveLength(1);
});

it('without that, an online payment closes the record with no cash', async () => {
  h.row.notes = withRiderTold(null, 'UNSURE');
  expect(await settleCodCollection('o1', 500, 'UPI', 'Razorpay')).toEqual({ cashAlreadyTaken: false });
  await markCodCollectedOnDelivery(h.db as never, 'o1');
  expect(h.row).toMatchObject({ status: 'COLLECTED', amountCollected: 0 });
});

it('keeps one "rider told" sentence and leaves other notes alone', () => {
  const cash = withRiderTold('Gate 2.', 'CASH');
  expect(riderTold(cash)).toBe('CASH');
  expect(riderTold(withRiderTold(cash, 'PAID'))).toBe('PAID');
  expect(withRiderTold(withRiderTold(cash, 'PAID'), null)).toBe('Gate 2.');
  expect(withRiderTold(withRiderTold(null, 'CASH'), null)).toBeNull();
  expect(riderTold(null)).toBeNull();
});
