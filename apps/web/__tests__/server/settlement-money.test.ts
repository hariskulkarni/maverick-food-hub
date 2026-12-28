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
  walletApplied: 0, loyaltyApplied: 0, reservationDepositApplied: 0, taxAmount: 50,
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
      { deliveredAt: { gte: from, lte: to } }, { deliveredAt: null, placedAt: { gte: from, lte: to } },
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
