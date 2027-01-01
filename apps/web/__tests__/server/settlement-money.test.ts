/**
 * Settlement rules with every expected value worked out by hand.
 * Base order: food 1000, packing 20, GST 50. Commission 15%, GST on it 18% (27.00), TDS 0.1% of 1020 (1.02).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ prisma: { restaurant: { findUniqueOrThrow: vi.fn() }, order: { findMany: vi.fn() } } }));
const blob = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/server/db', () => db);
vi.mock('@/server/2fa', () => ({
  getPlatformSecurity: async () => blob.value,
  setPlatformSecurity: async (patch: object) => { blob.value = { ...blob.value, ...patch }; },
}));

import { buildSettlementReport, settlementLineOf } from '@/server/settlement';
import { getSettlementTaxes, setSettlementTaxes } from '@/server/platform-settings';
import { istEndOfDay, istStartOfDay } from '@/lib/ist';

type Order = Parameters<typeof settlementLineOf>[0];
const cfg = { commissionPct: 15, paymentFeePct: 2 };
const order = (over: object = {}) => ({
  id: 'o1', code: 'TEST-1', status: 'DELIVERED', placedAt: new Date('2026-12-20T07:00:00Z'), deliveredAt: new Date('2026-12-20T08:00:00Z'),
  paymentMethod: 'COD', fulfillmentType: 'PICKUP',
  subtotal: 1000, packagingFee: 20, deliveryFee: 0, discountAmount: 0, signupBonusApplied: 0,
  walletApplied: 0, loyaltyApplied: 0, reservationDepositApplied: 0, taxAmount: 50, total: 1070,
  offerRedemptions: [], couponRedemption: null, payments: [], refunds: [], codCollection: null, ...over,
}) as unknown as Order;
const pay = (over: object = {}) => ({
  providerName: 'razorpay', status: 'CAPTURED', credentialOwnerId: 'r1', extraCapturedAt: null, gatewayFeePaise: null, gatewayTaxPaise: null, ...over,
});
const refund = (amount: number, over: object = {}) => ({ amount, destination: 'ORIGINAL_PAYMENT', payment: pay(), pgRecord: null, ...over });
const cod = (status: string, riderType = 'FLEET') => ({ status, rider: { riderType } });
const line = (over: object = {}) => settlementLineOf(order(over), cfg);

beforeEach(() => { blob.value = {}; });

describe('who holds the cash', () => {
  it('counter cash on a pickup order: the restaurant has 1070 and owes 178.02', () => {
    expect(line()).toMatchObject({
      netOrderValue: 1070, commission: 150, gstOnFee: 27, paymentFee: 0, tcs: 0, tds: 1.02, netDeductions: 178.02,
      collectedByMerchant: 1070, payout: -178.02, commissionReceivable: 178.02,
    });
  });
  it('a dedicated rider hands cash to the restaurant, unless it was reconciled into Flavrly', () => {
    expect(line({ codCollection: cod('COLLECTED', 'DEDICATED') }).payout).toBe(-178.02);
    expect(line({ codCollection: cod('RECONCILED', 'DEDICATED') }).payout).toBe(891.98);
  });
  it('a Flavrly rider holds the cash: held back until reconciled, then paid out', () => {
    expect(line({ codCollection: cod('COLLECTED') })).toMatchObject({ payout: 0, payoutHeld: 891.98, cashPending: true, collectedByMerchant: 0 });
    expect(line({ codCollection: cod('RECONCILED') })).toMatchObject({ payout: 891.98, payoutHeld: 0, cashPending: false });
  });
  it('cash order paid online at the door follows the gateway owner', () => {
    expect(line({ payments: [pay()], codCollection: cod('COLLECTED') }).payout).toBe(-178.02);
    expect(line({ payments: [pay({ credentialOwnerId: 'platform' })], codCollection: cod('COLLECTED') })).toMatchObject({ payout: 891.98, payoutHeld: 0 });
  });
  it('own gateway against the shared gateway', () => {
    const online = { paymentMethod: 'RAZORPAY' };
    expect(line({ ...online, payments: [pay()] }).payout).toBe(-178.02);
    // Fee 2% of 1070 = 21.40, GST on 171.40 = 30.85, deductions 203.27
    expect(line({ ...online, payments: [pay({ credentialOwnerId: 'platform' })] })).toMatchObject({ paymentFee: 21.4, gstOnFee: 30.85, payout: 866.73 });
  });
});

describe('refunds', () => {
  // 1000 + 20 + delivery 40 + GST 50 = 1110; refund 50 keeps 1060/1110 of everything.
  const online = { paymentMethod: 'RAZORPAY', fulfillmentType: 'DELIVERY', deliveryFee: 40, payments: [pay()] };
  const partial = { netOrderValue: 1060, refunded: 50, commission: 143.24, gstOnFee: 25.78, tds: 1.01, collectedByMerchant: 1060, payout: -170.03 };
  it.each(['DELIVERED', 'REFUND_PENDING', 'REFUND_INITIATED', 'REFUNDED'])('a partial refund only reduces a delivered order (status %s)', (status) => {
    expect(line({ ...online, status, refunds: [refund(50)] })).toMatchObject(partial);
  });
  it('a full refund leaves nothing owed', () => {
    expect(line({ ...online, status: 'REFUNDED', refunds: [refund(1110)] })).toMatchObject({ netOrderValue: 0, netDeductions: 0, collectedByMerchant: 0, payout: 0 });
  });
  it('a wallet refund was paid by Flavrly, so the restaurant owes it back', () => {
    expect(line({ ...online, refunds: [refund(50, { destination: 'WALLET' })] }).payout).toBe(-220.03);
  });
  it('giving back a duplicate or late payment does not touch the order', () => {
    const extra = [refund(1110, { payment: pay({ extraCapturedAt: new Date() }) }), refund(1110, { payment: null, pgRecord: { allocationKind: 'LATE_COLLECTION' } })];
    expect(line({ ...online, refunds: extra })).toMatchObject({ refunded: 0, commission: 150 });
  });
  it('a cancelled order that was never delivered carries nothing', () => {
    expect(line({ ...online, status: 'REFUNDED', deliveredAt: null, refunds: [refund(1110)] })).toMatchObject({ delivered: false, payout: 0 });
  });
});

describe('a cash order that was also paid online', () => {
  const P = { credentialOwnerId: 'platform' };
  const both = (keys: object, status: string, rider: string, refunds: object[] = [], cash = 1070) => ({
    payments: [pay({ amount: 1070, ...keys })], refunds, codCollection: { ...cod(status, rider), amountCollected: cash },
  });
  const plain = (status: string, rider: string, cash = 1070) => ({ codCollection: { ...cod(status, rider), amountCollected: cash } });
  const cases = [{}, P].flatMap((keys) => ['FLEET', 'DEDICATED'].flatMap((rider) => ['COLLECTED', 'RECONCILED'].map((status) => ({ keys, rider, status }))));

  it.each(cases)('online refunded in full settles exactly like plain cash: %o', ({ keys, rider, status }) => {
    const paid = both({ ...keys, status: 'REFUNDED', gatewayFeePaise: 2140, gatewayTaxPaise: 326 }, status, rider, [refund(1070)]);
    expect(line(paid)).toEqual(line(plain(status, rider)));
    // A later wallet refund for a missing item is a refund of the cash order.
    const later = refund(100, { destination: 'WALLET', payment: null });
    expect(line({ ...paid, refunds: [refund(1070), later] })).toEqual(line({ ...plain(status, rider), refunds: [later] }));
  });
  it.each(cases)('both kept: the online payment pays for the order, the cash is owed back: %o', ({ keys, rider, status }) => {
    expect(line(both(keys, status, rider))).toMatchObject({ payout: keys === P ? 891.98 : -178.02, payoutHeld: 0, refunded: 0 });
  });
  it.each(cases)('cash returned and waived settles like an order paid online: %o', ({ keys, rider }) => {
    const alone = { payments: [pay({ amount: 1070, ...keys })], codCollection: { ...cod('COLLECTED', rider), amountCollected: 0 } };
    expect(line(both(keys, 'WAIVED', rider))).toEqual(line(alone));
    expect(line({ ...both(keys, 'WAIVED', rider), refunds: [refund(50)] })).toEqual(line({ ...alone, refunds: [refund(50)] }));
  });
  // 400 of the online money went back, so the order is paid with 670 online and 400 of the cash.
  it.each([
    [{}, 'FLEET', 'COLLECTED', { collectedByMerchant: 670, payout: 0, payoutHeld: 221.98 }],
    [{}, 'FLEET', 'RECONCILED', { collectedByMerchant: 670, payout: 221.98, payoutHeld: 0 }],
    [{}, 'DEDICATED', 'COLLECTED', { collectedByMerchant: 1070, payout: -178.02, payoutHeld: 0 }],
    [P, 'FLEET', 'COLLECTED', { collectedByMerchant: 0, payout: 0, payoutHeld: 891.98 }],
    [P, 'FLEET', 'RECONCILED', { collectedByMerchant: 0, payout: 891.98, payoutHeld: 0 }],
    [P, 'DEDICATED', 'COLLECTED', { collectedByMerchant: 400, payout: 491.98, payoutHeld: 0 }],
  ])('part of the online payment back does not reduce the order: %o %s %s', (keys, rider, status, want) => {
    expect(line(both(keys, status, rider, [refund(400)]))).toMatchObject({ refunded: 0, netOrderValue: 1070, commission: 150, ...want });
  });
  it.each(cases)('only what was paid twice is outside the order: %o', ({ keys, rider, status }) => {
    // 500 cash and 1070 online: 500 was paid twice.
    const some = (n: number) => line(both(keys, status, rider, [refund(n)], 500));
    expect(some(500)).toMatchObject({ refunded: 0, netOrderValue: 1070 });
    expect(some(600)).toMatchObject({ refunded: 100, netOrderValue: 970 });
    // All of it back leaves a cash order of which 500 was paid.
    const all = some(1070);
    expect(all).toMatchObject({ refunded: 570, netOrderValue: 500, collectedByMerchant: rider === 'DEDICATED' && status === 'COLLECTED' ? 500 : 0 });
  });
  it('the extra money given back as wallet credit does not reduce the order either', () => {
    expect(line(both({}, 'RECONCILED', 'FLEET', [refund(1070, { destination: 'WALLET' })]))).toMatchObject({ refunded: 0, payout: -178.02 });
    // Flavrly gave its 1070 to the customer and the restaurant keeps the cash.
    expect(line(both(P, 'COLLECTED', 'DEDICATED', [refund(1070, { destination: 'WALLET' })]))).toMatchObject({ collectedByMerchant: 1070, payout: -178.02 });
  });
});

describe('what Flavrly pays for', () => {
  it('wallet money is credited to a restaurant that received only the rest', () => {
    // Value 1070, the customer paid 770 in cash and 300 from the wallet: 1070 - 178.02 - 770
    expect(line({ walletApplied: 300 })).toMatchObject({ collectedByMerchant: 770, payout: 121.98 });
    expect(line({ loyaltyApplied: 300 })).toMatchObject({ collectedByMerchant: 770, payout: 121.98 });
  });
  it('a platform coupon and the signup bonus are paid back and do not lower commission', () => {
    // GST on 900 = 45. Value 965 in cash; 100 comes from Flavrly: 965 - 178.02 + 100 - 965
    const platform = { discountAmount: 100, taxAmount: 45, couponRedemption: { amountOff: 100, coupon: { branchId: null } } };
    expect(line(platform)).toMatchObject({ commission: 150, netAdditions: 100, payout: -78.02 });
    expect(line({ signupBonusApplied: 100 })).toMatchObject({ commission: 150, netAdditions: 100, payout: -78.02 });
  });
  it("the restaurant's own offer lowers commission and is not paid back", () => {
    const own = { discountAmount: 100, taxAmount: 45, offerRedemptions: [{ amountOff: 100, offer: { name: 'TEST10', restaurantId: 'r1' } }] };
    expect(line(own)).toMatchObject({ commission: 135, netAdditions: 0, collectedByMerchant: 965, payout: -160.32 });
  });
  it('a table deposit is money the restaurant already has', () => {
    expect(line({ reservationDepositApplied: 200 })).toMatchObject({ collectedByMerchant: 1070, payout: -178.02 });
    expect(line({ paymentMethod: 'WALLET', walletApplied: 870, reservationDepositApplied: 200 }).collectedByMerchant).toBe(200);
  });
});

describe('report', () => {
  it('uses India days, the delivery date and the rates from settings', async () => {
    db.prisma.restaurant.findUniqueOrThrow.mockResolvedValue({ id: 'r1', name: 'Test Kitchen', commissionPct: 15, paymentFeePct: 2, settlementCycle: 'WEEKLY', branches: [{ id: 'b1' }] });
    // Placed 23:50 on the 19th, delivered 00:20 on the 20th, India time.
    db.prisma.order.findMany.mockResolvedValue([order({ placedAt: new Date('2026-12-19T18:20:00Z'), deliveredAt: new Date('2026-12-19T18:50:00Z') })]);
    await setSettlementTaxes({ tcsPct: 1, tdsPct: 1 });
    const from = istStartOfDay('2026-12-20'), to = istEndOfDay('2026-12-20');
    const rep = await buildSettlementReport('r1', from, to);

    expect(rep.period).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(rep.lines[0]!.date).toBe('2026-12-20');
    expect(db.prisma.order.findMany.mock.calls[0]![0].where.OR).toEqual([
      { deliveredAt: { gte: from, lte: to } }, { deliveredAt: null, placedAt: { gte: from, lte: to }, status: { in: expect.arrayContaining(['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'DELIVERY_FAILED', 'REFUNDED']) } },
    ]);
    // 150 + 27 + 1% of 1020 twice
    expect(rep.summary).toMatchObject({ netPayout: -197.4, commission: 150, directToMerchantOrders: 1 });
    expect(rep.payoutBreakup.map((r) => r.particular)).toContain('TCS (1%)');
  });
  it('tax rates default to 0 and 0.1, and nonsense falls back', async () => {
    expect(await getSettlementTaxes()).toEqual({ tcsPct: 0, tdsPct: 0.1 });
    blob.value = { tcsPct: -1, tdsPct: 'x' };
    expect(await getSettlementTaxes()).toEqual({ tcsPct: 0, tdsPct: 0.1 });
  });
});
