/**
 * Partner settlement engine: the per-order breakdown and the period roll-ups behind the Settlement Report.
 * It is information, not a payout instruction. A negative figure means the restaurant owes Flavrly.
 *
 * Per delivered order:
 *   Net order value (A)  = subtotal + packaging + delivery − discounts − signup bonus + GST collected
 *   Net deductions (C)   = commission + payment fee + GST on both + TCS + TDS
 *   Net additions (D)    = discounts Flavrly pays for (platform-wide coupons and offers, signup bonus)
 *   Collected by the restaurant (F) = what the customer paid straight to it
 *   Held back (H)        = nobody should pay this out yet
 *   Settlement (E)       = A − C + D − F − H
 *
 * Who holds the money:
 *   - Direct UPI (providerName 'youpi') and a restaurant's own gateway keys: the restaurant.
 *   - Platform gateway keys: Flavrly. No recorded owner: held back until someone checks.
 *   - Cash: the restaurant (counter, dine-in, its own staff or dedicated rider), unless a Flavrly rider
 *     collected it or finance reconciled it into Flavrly's account. Rider cash is held back until reconciled.
 *   - Wallet money and loyalty points are held by Flavrly, so they are never part of F. A table deposit is.
 *
 * Refunds scale the whole order down, whatever its status: a refund of x% of what the customer paid removes x%
 * of A, C and D. F falls only by what the restaurant's own gateway sent back.
 *
 * A cash order that was also paid online holds the same money twice (paidTwice). Giving back up to that much is not a
 * refund of the order. Once the online payment is back, the order settles as a plain cash order.
 *
 * When the gateway's real fee and tax are stored they replace the estimated payment fee and its GST.
 */
import { prisma } from './db';
import { moneyNeverArrived, paidTwice, RESTAURANT_HAS_CASH } from '@/lib/checkout-helpers';
import { OrderStatus, type Prisma } from '@prisma/client';
import { commissionBase, commissionOn, DEFAULT_TCS_PCT, DEFAULT_TDS_PCT, GST_ON_FEE_PCT, type SettlementTaxes } from '@/lib/platform-fees';
import { istDayKey } from '@/lib/ist';
import { CANCELLED_STATUSES } from '@/lib/order-actions';
import { getSettlementTaxes } from './platform-settings';

const DELIVERED = OrderStatus.DELIVERED;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => (v == null ? 0 : Number(v));

export interface SettlementConfig {
  commissionPct: number;
  paymentFeePct: number;
  gstOnFeePct?: number;
  tcsPct?: number;
  tdsPct?: number;
}

export interface OrderLike {
  id: string;
  code: string;
  placedAt: Date;
  /** Set once the order was handed over; a later refund changes the status but not this. */
  deliveredAt?: Date | null;
  status: OrderStatus;
  paymentMethod: string;
  fulfillmentType: string;
  discountConstruct: string;
  subtotal: number;
  packagingFee: number;
  deliveryFee: number;
  discountAmount: number;     // every coupon and offer discount
  platformDiscount?: number;  // the part of discountAmount Flavrly pays for
  platformDelivery?: number;  // delivery fee waived by a reward of Flavrly: not in deliveryFee, paid to the restaurant
  signupBonusApplied: number; // new-customer credit, paid by Flavrly
  walletApplied?: number;
  loyaltyApplied?: number;
  reservationDepositApplied?: number;
  taxAmount: number;          // GST collected from customer
  /** Refunds that did not fail; `toOriginal` is the part sent back to the original payment method. */
  refunded?: { total: number; toOriginal: number };
  /** A Flavrly rider took cash that finance has not reconciled yet. */
  cashPending?: boolean;
  /** The money went straight to the restaurant (direct UPI, its own gateway keys, or cash). */
  directToMerchant?: boolean;
  /** Cash the restaurant's side kept for an order that was partly paid online. */
  cashToMerchant?: number;
  /** A gateway captured the money but whose keys collected it was not recorded: hold the payout until someone checks. */
  ownerUnknown?: boolean;
  /** Fee and tax reported by the gateway, in rupees. The fee includes the tax. */
  gatewayFee?: { fee: number; tax: number } | null;
}

export type SettlementMode = 'PLATFORM_COLLECTED' | 'DIRECT_TO_MERCHANT';

export interface SettlementLine {
  orderId: string;
  code: string;
  date: string;
  status: string;
  delivered: boolean;
  paymentMethod: string;
  fulfillmentType: string;
  discountConstruct: string;
  subtotal: number;
  packaging: number;
  delivery: number;
  discountPromo: number;
  discountBonus: number;
  gstCollected: number;
  refunded: number;            // refunds given on this order
  netOrderValue: number;       // A
  commissionableValue: number;
  commissionPct: number;
  commission: number;
  paymentFee: number;
  feeSubtotal: number;
  gstOnFee: number;
  tcs: number;
  tds: number;
  govtCharges: number;
  netDeductions: number;       // C
  netAdditions: number;        // D
  payout: number;              // E: negative when the restaurant owes Flavrly
  settlementMode: SettlementMode;
  collectedByMerchant: number; // F
  commissionReceivable: number; // what the restaurant owes on this order (−E when E is negative)
  needsCheck: boolean;         // collecting account not recorded
  cashPending: boolean;        // rider cash not reconciled yet
  payoutHeld: number;          // H
}

/** Pure: compute a settlement line from one order + config. */
export function computeSettlementLine(o: OrderLike, cfg: SettlementConfig): SettlementLine {
  const gstFeePct = cfg.gstOnFeePct ?? GST_ON_FEE_PCT;
  const tcsPct = cfg.tcsPct ?? DEFAULT_TCS_PCT;
  const tdsPct = cfg.tdsPct ?? DEFAULT_TDS_PCT;

  const subtotal = num(o.subtotal);
  const packaging = num(o.packagingFee);
  const delivery = num(o.deliveryFee);
  const promo = num(o.discountAmount);
  const bonus = num(o.signupBonusApplied);
  const gst = num(o.taxAmount);
  const delivered = o.deliveredAt != null || o.status === DELIVERED;
  const direct = !!o.directToMerchant;
  const facts = {
    orderId: o.id, code: o.code, date: istDayKey(o.deliveredAt ?? o.placedAt),
    status: o.status, delivered, paymentMethod: o.paymentMethod,
    fulfillmentType: o.fulfillmentType, discountConstruct: o.discountConstruct,
    subtotal, packaging, delivery, discountPromo: promo, discountBonus: bonus, gstCollected: gst,
    commissionPct: cfg.commissionPct,
    settlementMode: (direct ? 'DIRECT_TO_MERCHANT' : 'PLATFORM_COLLECTED') as SettlementMode,
  };

  // Orders that were never handed over (cancelled/failed) carry no settlement value.
  if (!delivered) {
    return {
      ...facts, refunded: 0,
      netOrderValue: 0, commissionableValue: 0, commission: 0,
      paymentFee: 0, feeSubtotal: 0, gstOnFee: 0, tcs: 0, tds: 0, govtCharges: 0,
      netDeductions: 0, netAdditions: 0, payout: 0,
      collectedByMerchant: 0, commissionReceivable: 0, needsCheck: false, cashPending: false, payoutHeld: 0,
    };
  }

  const platformDiscount = Math.min(promo, num(o.platformDiscount));
  const platformTenders = num(o.walletApplied) + num(o.loyaltyApplied);
  const fullValue = r2(subtotal + packaging + delivery - promo - bonus + gst);
  // What a refund can return: gateway, cash and wallet money. Points and a table deposit are not refunded in money.
  const paid = r2(fullValue - num(o.loyaltyApplied) - num(o.reservationDepositApplied));
  const refunded = r2(Math.min(Math.max(0, paid), num(o.refunded?.total)));
  const keep = refunded > 0 ? 1 - refunded / paid : 1;

  const netOrderValue = r2(fullValue * keep);
  const commissionableValue = r2(commissionBase(subtotal, promo - platformDiscount) * keep);
  const commission = commissionOn(commissionableValue, cfg.commissionPct);
  // No payment fee on money the restaurant collected: its own gateway charges it directly.
  const actual = direct ? null : o.gatewayFee;
  const deposit = num(o.reservationDepositApplied); // paid to the restaurant when the table was booked
  const viaGateway = o.paymentMethod !== 'COD' && !direct ? Math.max(0, fullValue - platformTenders - deposit) * keep : 0;
  const paymentFee = actual ? r2((actual.fee - actual.tax) * keep) : r2(viaGateway * (cfg.paymentFeePct / 100));
  const feeSubtotal = r2(commission + paymentFee);
  const gstOnFee = actual ? r2(commission * (gstFeePct / 100) + actual.tax * keep) : r2(feeSubtotal * (gstFeePct / 100));
  const tcs = r2((netOrderValue - gst * keep) * (tcsPct / 100)); // value of the supply, without GST
  const grossOrderValue = (subtotal + packaging + delivery) * keep; // pre-discount, pre-GST gross
  const tds = r2(grossOrderValue * (tdsPct / 100));
  const govtCharges = r2(gstOnFee + tcs + tds);
  const netDeductions = r2(feeSubtotal + gstOnFee + tcs + tds);
  const netAdditions = r2((platformDiscount + bonus + num(o.platformDelivery)) * keep);
  const collectedByMerchant = r2((direct ? Math.max(0, fullValue - platformTenders - num(o.refunded?.toOriginal)) : deposit) + num(o.cashToMerchant));
  const due = r2(netOrderValue - netDeductions + netAdditions - collectedByMerchant);
  const payoutHeld = o.ownerUnknown || o.cashPending ? Math.max(0, due) : 0;
  const payout = r2(due - payoutHeld);

  return {
    ...facts, refunded,
    netOrderValue, commissionableValue, commission,
    paymentFee, feeSubtotal, gstOnFee, tcs, tds, govtCharges,
    netDeductions, netAdditions, payout,
    collectedByMerchant, commissionReceivable: Math.max(0, -payout),
    needsCheck: !!o.ownerUnknown, cashPending: !!o.cashPending, payoutHeld,
  };
}

/** Days before today a settlement covers when no start date is given (7 days in all). */
export const SETTLEMENT_DAYS = 6;

type PaymentLike = {
  providerName: string | null; status: string; credentialOwnerId: string | null; extraCapturedAt: Date | null;
  gatewayFeePaise: number | null; gatewayTaxPaise: number | null;
};

/** The cash record of a COD order; null when no rider was ever assigned to it. */
type CashLike = { status: string; notes?: string | null; rider: { riderType: string } } | null;

/** Pure: who holds the money for an order, from its payments. Pass `cash` for a COD order only. */
export function collectionOf(
  payments: PaymentLike[],
  cash?: CashLike,
): Pick<OrderLike, 'directToMerchant' | 'ownerUnknown' | 'gatewayFee' | 'cashPending'> {
  const paid = payments.filter((p) => (p.status === 'CAPTURED' || p.status === 'REFUNDED') && !p.extraCapturedAt);
  if (paid.some((p) => p.providerName === 'youpi')) return { directToMerchant: true };
  const gateway = paid.filter((p) => p.providerName === 'razorpay' || p.providerName === 'phonepe');
  if (!gateway.length && cash !== undefined) {
    // RECONCILED means the cash reached Flavrly's bank account, whoever carried it.
    const reconciled = cash?.status === 'RECONCILED';
    const withRestaurant = cash?.rider.riderType === 'DEDICATED' || cash?.notes?.includes(RESTAURANT_HAS_CASH);
    if (!cash || (withRestaurant && !reconciled)) return { directToMerchant: true };
    return { directToMerchant: false, cashPending: !reconciled && cash.status !== 'WAIVED' };
  }
  const withFee = gateway.find((p) => p.gatewayFeePaise != null);
  const gatewayFee = withFee ? { fee: withFee.gatewayFeePaise! / 100, tax: (withFee.gatewayTaxPaise ?? 0) / 100 } : null;
  const direct = gateway.filter((p) => p.credentialOwnerId && p.credentialOwnerId !== 'platform');
  const unknown = gateway.filter((p) => !p.credentialOwnerId);
  if (unknown.length || (direct.length && direct.length < gateway.length)) {
    return { ownerUnknown: true, gatewayFee };
  }
  return { directToMerchant: direct.length > 0, gatewayFee };
}

/** Everything a settlement line needs. Pair with `settlementLineOf`. */
export const SETTLEMENT_ORDER_SELECT = {
  id: true, code: true, status: true, placedAt: true, deliveredAt: true, paymentMethod: true, fulfillmentType: true,
  subtotal: true, packagingFee: true, deliveryFee: true, discountAmount: true, signupBonusApplied: true,
  walletApplied: true, loyaltyApplied: true, reservationDepositApplied: true, taxAmount: true, total: true,
  offerRedemptions: { select: { amountOff: true, breakdown: true, offer: { select: { name: true, restaurantId: true } } } },
  couponRedemption: { select: { amountOff: true, coupon: { select: { branchId: true } } } },
  payments: {
    select: {
      method: true, amount: true, providerName: true, status: true, credentialOwnerId: true, extraCapturedAt: true, gatewayFeePaise: true, gatewayTaxPaise: true,
    },
  },
  refunds: {
    where: { status: { not: 'FAILED' } },
    select: {
      amount: true, destination: true,
      payment: { select: { providerName: true, status: true, extraCapturedAt: true } },
      pgRecord: { select: { allocationKind: true } },
    },
  },
  codCollection: { select: { status: true, amountCollected: true, notes: true, rider: { select: { riderType: true } } } },
} satisfies Prisma.OrderSelect;

type SettlementOrder = Prisma.OrderGetPayload<{ select: typeof SETTLEMENT_ORDER_SELECT }>;

/** Refunds that count against the order, and who holds its money. */
function moneyOf(o: SettlementOrder, back: number, toOriginal: number): Partial<OrderLike> {
  const twice = paidTwice(o);
  if (!twice) return { refunded: { total: back, toOriginal }, ...collectionOf(o.payments, o.paymentMethod === 'COD' ? o.codCollection : undefined) };
  const total = r2(Math.max(0, back - twice));
  const cash = collectionOf([], o.codCollection);
  const online = o.payments.filter((p) => (p.status === 'CAPTURED' || p.status === 'REFUNDED') && !p.extraCapturedAt).reduce((s, p) => s + num(p.amount), 0);
  if (toOriginal >= online) return { refunded: { total, toOriginal: r2(Math.max(0, toOriginal - twice)) }, ...cash };
  // Both are still held, at least in part: the cash pays for whatever already went back.
  const byCash = r2(Math.min(num(o.codCollection?.amountCollected), num(o.total)) - Math.max(0, twice - back));
  return {
    refunded: { total, toOriginal },
    ...collectionOf(o.payments),
    ...(byCash > 0 && (cash.directToMerchant ? { cashToMerchant: byCash } : { cashPending: cash.cashPending })),
  };
}

/**
 * The refunds that reduce the order. Same rule as razorpay/refunds.ts isOutsideOrder: giving back a duplicate or late
 * payment does not.
 */
export const orderRefunds = <R extends Pick<SettlementOrder['refunds'][number], 'payment' | 'pgRecord'>>(refunds: R[]): R[] =>
  refunds.filter((r) => {
    const p = r.payment;
    if (p?.providerName === 'razorpay' && (p.extraCapturedAt || (p.status !== 'CAPTURED' && p.status !== 'REFUNDED'))) return false;
    return !r.pgRecord || r.pgRecord.allocationKind === 'ORDER_PAYMENT';
  });

/** The settlement line of a stored order. Every report takes its commission from here. */
export function settlementLineOf(o: SettlementOrder, cfg: SettlementConfig): SettlementLine {
  const refunds = orderRefunds(o.refunds);
  const total = (list: { amount: unknown }[]) => r2(list.reduce((s, r) => s + num(r.amount), 0));
  // A coupon without a branch and an offer without a restaurant are platform-wide: Flavrly pays for them.
  const waives = (r: SettlementOrder['offerRedemptions'][number]) => (r.breakdown as { type?: string } | null)?.type === 'FREE_DELIVERY';
  const byPlatform = o.offerRedemptions.filter((r) => !r.offer.restaurantId);
  const platformDelivery = r2(byPlatform.filter(waives).reduce((s, r) => s + num(r.amountOff), 0));
  const platformDiscount = r2(
    (o.couponRedemption && !o.couponRedemption.coupon.branchId ? num(o.couponRedemption.amountOff) : 0) +
      byPlatform.filter((r) => !waives(r)).reduce((s, r) => s + num(r.amountOff), 0),
  );
  return computeSettlementLine(
    {
      id: o.id, code: o.code, placedAt: o.placedAt, deliveredAt: o.deliveredAt, status: o.status,
      paymentMethod: o.paymentMethod, fulfillmentType: o.fulfillmentType,
      discountConstruct: constructOf(o),
      subtotal: num(o.subtotal), packagingFee: num(o.packagingFee), deliveryFee: num(o.deliveryFee),
      discountAmount: num(o.discountAmount), platformDiscount, platformDelivery, signupBonusApplied: num(o.signupBonusApplied),
      walletApplied: num(o.walletApplied), loyaltyApplied: num(o.loyaltyApplied),
      reservationDepositApplied: num(o.reservationDepositApplied), taxAmount: num(o.taxAmount),
      ...moneyOf(o, total(refunds), total(refunds.filter((r) => r.destination === 'ORIGINAL_PAYMENT'))),
    },
    cfg,
  );
}

export interface SettlementReport {
  restaurant: { id: string; name: string; legalName: string | null; gstin: string | null; pan: string | null; bankAccountLast4: string | null; settlementCycle: string; commissionPct: number; paymentFeePct: number };
  taxes: SettlementTaxes;
  period: { from: string; to: string };
  summary: { deliveredOrders: number; cancelledOrders: number; totalOrders: number; netOrderValue: number; netDeductions: number; netAdditions: number; netPayout: number; directToMerchantOrders: number; collectedByMerchant: number; commissionReceivable: number; needsCheckOrders: number; cashPendingOrders: number; payoutHeld: number; commission: number };
  payoutBreakup: { sno: string; particular: string; delivered: number; cancelled: number; total: number }[];
  lines: SettlementLine[];
  discountsSummary: { construct: string; orders: number; subtotal: number; discountGiven: number; discountPerOrder: number; effectivePct: number }[];
  tax: { component: string; basis: string; rate: string; total: number }[];
}

function constructOf(o: { offerRedemptions?: { offer?: unknown }[]; couponRedemption?: unknown; signupBonusApplied: unknown; discountAmount: unknown }): string {
  const off = o.offerRedemptions?.[0]?.offer as { name?: string; title?: string } | undefined;
  if (off) return off.name ?? off.title ?? 'Offer';
  if (o.couponRedemption) return 'Coupon';
  if (num(o.signupBonusApplied) > 0) return 'Signup bonus';
  if (num(o.discountAmount) > 0) return 'Promo';
  return 'None';
}

/** Orders that ended without a delivery. One that is still on its way is not in the statement yet. */
const ENDED: OrderStatus[] = [...CANCELLED_STATUSES, 'DELIVERY_FAILED', 'REFUND_PENDING', 'REFUND_INITIATED', 'REFUNDED'];

/** An order belongs to the day it was delivered; one that never was belongs to the day it was placed. */
export async function buildSettlementReport(restaurantId: string, from: Date, to: Date): Promise<SettlementReport> {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      id: true, name: true, legalName: true, gstin: true, pan: true,
      bankAccountLast4: true, settlementCycle: true, commissionPct: true, paymentFeePct: true,
      branches: { select: { id: true } },
    },
  });
  const branchIds = restaurant.branches.map((b) => b.id);
  const taxes = await getSettlementTaxes();
  const cfg: SettlementConfig = { commissionPct: restaurant.commissionPct, paymentFeePct: restaurant.paymentFeePct, ...taxes };

  const range = { gte: from, lte: to };
  const orders = await prisma.order.findMany({
    where: { branchId: { in: branchIds }, isTest: false, OR: [{ deliveredAt: range }, { deliveredAt: null, placedAt: range, status: { in: [DELIVERED, ...ENDED] } }] },
    orderBy: { placedAt: 'asc' },
    select: SETTLEMENT_ORDER_SELECT,
  });
  // An online order that nobody paid was never an order for the restaurant, so the statement leaves it out.
  const lines = orders.filter((o) => o.deliveredAt || !moneyNeverArrived(o)).map((o) => settlementLineOf(o, cfg));

  const delivered = lines.filter((l) => l.delivered);
  const cancelled = lines.filter((l) => !l.delivered);
  const sum = (arr: SettlementLine[], k: keyof SettlementLine) => r2(arr.reduce((s, l) => s + (l[k] as number), 0));

  const summary = {
    deliveredOrders: delivered.length,
    cancelledOrders: cancelled.length,
    totalOrders: lines.length,
    netOrderValue: sum(delivered, 'netOrderValue'),
    netDeductions: sum(delivered, 'netDeductions'),
    netAdditions: sum(delivered, 'netAdditions'),
    netPayout: sum(delivered, 'payout'),
    directToMerchantOrders: delivered.filter((l) => l.settlementMode === 'DIRECT_TO_MERCHANT').length,
    collectedByMerchant: sum(delivered, 'collectedByMerchant'),
    commissionReceivable: sum(delivered, 'commissionReceivable'),
    needsCheckOrders: delivered.filter((l) => l.needsCheck).length,
    cashPendingOrders: delivered.filter((l) => l.cashPending).length,
    payoutHeld: sum(delivered, 'payoutHeld'),
    commission: sum(delivered, 'commission'),
  };

  const row = (sno: string, particular: string, k: keyof SettlementLine) => ({
    sno, particular, delivered: sum(delivered, k), cancelled: sum(cancelled, k), total: sum(lines, k),
  });
  const payoutBreakup = [
    row('A', 'Net order value (A)', 'netOrderValue'),
    row('1', 'Subtotal (items total)', 'subtotal'),
    row('2', 'Packaging charge', 'packaging'),
    row('3', 'Delivery charge from customer', 'delivery'),
    row('4', 'Coupon and offer discounts', 'discountPromo'),
    row('5', 'Signup-bonus discount', 'discountBonus'),
    row('6', 'GST collected from customer', 'gstCollected'),
    row('6a', 'Refunds given to customers', 'refunded'),
    row('B', 'Commission / service fee', 'commission'),
    row('7', 'Payment mechanism fee', 'paymentFee'),
    row('8', `GST on fees (${GST_ON_FEE_PCT}%)`, 'gstOnFee'),
    row('9', `TCS (${taxes.tcsPct}%)`, 'tcs'),
    row('10', `TDS on e-commerce sales (${taxes.tdsPct}%)`, 'tds'),
    row('C', 'Net deductions (C)', 'netDeductions'),
    row('D', 'Paid by Flavrly: platform offers and signup bonus (D)', 'netAdditions'),
    row('F', 'Collected by the restaurant: cash, direct UPI or own gateway (F)', 'collectedByMerchant'),
    row('H', 'Held back: collector unknown, or rider cash not reconciled (H)', 'payoutHeld'),
    row('E', 'Net settlement (A − C + D − F − H). Negative: the restaurant owes Flavrly', 'payout'),
  ];

  // Discounts summary grouped by construct (delivered orders).
  const byConstruct = new Map<string, { orders: number; subtotal: number; discount: number }>();
  for (const l of delivered) {
    const g = byConstruct.get(l.discountConstruct) ?? { orders: 0, subtotal: 0, discount: 0 };
    g.orders += 1; g.subtotal += l.subtotal; g.discount += l.discountPromo + l.discountBonus;
    byConstruct.set(l.discountConstruct, g);
  }
  const discountsSummary = [...byConstruct.entries()].map(([construct, g]) => ({
    construct, orders: g.orders, subtotal: r2(g.subtotal), discountGiven: r2(g.discount),
    discountPerOrder: g.orders ? r2(g.discount / g.orders) : 0,
    effectivePct: g.subtotal ? r2((g.discount / g.subtotal) * 100) : 0,
  })).sort((a, b) => b.discountGiven - a.discountGiven);

  const tax = [
    { component: 'GST collected from customer', basis: 'On food (customer)', rate: 'as charged', total: sum(delivered, 'gstCollected') },
    { component: 'Commission / service fee', basis: 'Commissionable value', rate: `${cfg.commissionPct}%`, total: sum(delivered, 'commission') },
    { component: 'Payment mechanism fee', basis: 'Online amount Flavrly collected', rate: `${cfg.paymentFeePct}% or actual`, total: sum(delivered, 'paymentFee') },
    { component: 'GST on platform fees', basis: 'Commission + payment fee', rate: `${GST_ON_FEE_PCT}%`, total: sum(delivered, 'gstOnFee') },
    { component: 'TCS under GST (Sec 52)', basis: 'Net order value', rate: `${taxes.tcsPct}%`, total: sum(delivered, 'tcs') },
    { component: 'TDS on e-commerce sales (earlier Sec 194O)', basis: 'Gross order value', rate: `${taxes.tdsPct}%`, total: sum(delivered, 'tds') },
    { component: 'Total government charges', basis: 'TCS + TDS + GST on fees', rate: '—', total: sum(delivered, 'govtCharges') },
  ];

  return {
    restaurant: {
      id: restaurant.id, name: restaurant.name, legalName: restaurant.legalName,
      gstin: restaurant.gstin, pan: restaurant.pan, bankAccountLast4: restaurant.bankAccountLast4,
      settlementCycle: restaurant.settlementCycle, commissionPct: restaurant.commissionPct, paymentFeePct: restaurant.paymentFeePct,
    },
    taxes,
    period: { from: istDayKey(from), to: istDayKey(to) },
    summary, payoutBreakup, lines, discountsSummary, tax,
  };
}
