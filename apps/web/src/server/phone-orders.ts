/**
 * Phone orders, the staff side: look the caller up, price, create, change, send the link, cancel.
 * What the caller does with the link is in phone-order-pay.ts; when an order may still be paid is in phone-order-rules.ts.
 *
 * Every id is checked against the staff member's own restaurant.
 */
import { createHash, randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { OrderStatus, Role, type PhoneOrderClosedReason, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { moneyBack } from '@/lib/checkout-helpers';
import { istStartOfDay } from '@/lib/ist';
import { itemLabel } from '@/lib/kot';
import {
  DEFAULT_EXPIRY_MIN, EXPIRY_CHOICES, MAX_SENDS, SCHEDULED_EXPIRY_MIN, SEND_GAP_MS,
  payLink, phoneOrderMessage, phoneOrderMessageVars, phoneOrderStage, smsUrl, whatsappUrl,
  type MoneyBackState, type PhoneOrderCaller, type PhoneOrderDetail, type PhoneOrderPastLine, type PhoneOrderQuote, type PhoneOrderRow,
  type PhoneOrderSavedAddress,
} from '@/lib/phone-order';
import { audit } from './audit';
import { formatNextOpenLabel, hasPriceWhere, isComboOrderable, notServedMessage, servedAtTime, servingTime } from './category-availability';
import { quoteCart } from './checkout-quote';
import { resolveQualifyingFreebie } from './freebies';
import { prisma } from './db';
import { groupRootIdFor } from './group-scope';
import { log } from './log';
import { MenuSelectionError } from './menu-selections';
import { notify, phoneOrderSenders } from './notifications';
import { BenefitUnavailableError } from './order-benefits';
import { CheckoutRejectedError, OrderTransitionError, placeOrder, publishPhoneOrder, transitionOrder } from './orders';
import { ONLINE_MIN_MESSAGE, RAZORPAY_MIN_PAISE } from './payments/razorpay';
import { razorpaySiteUrl } from './payments/razorpay-creds';
import { checkPaymentLink, closePaymentLinks, extendPaymentLinks, linkTextAccount, linkTextState, textPaymentLink } from './payments/razorpay-link';
import { inTestMode } from './payments/mode';
import { isLinkRow } from './payments/razorpay-reconcile';
import { reconcileRazorpayPayment } from './payments/reconcile';
import { maskPhone, toIndianMobileE164 } from './phone';
import { NO_PHONE_PAYMENTS, PHONE_ORDER_CHANGED, branchClosed, orderUnavailable, phoneOrderToken, phonePaymentsAvailable, phoneTokenHash } from './phone-order-rules';
import { buildReorder } from './reorder';
import type { PhoneOrderStaff as Staff } from './tenancy';
import { findUserByPhone } from './user-lookup';

/** A refusal in plain words for the person on the screen. */
export class PhoneOrderError extends Error {
  constructor(message: string, readonly reason: string, readonly status = 409, readonly phoneOrder?: PhoneOrderRow) {
    super(message);
  }
}
const notFound = () => new PhoneOrderError('Phone order not found.', 'not_found', 404);
const alreadyPaid = () => new PhoneOrderError('The customer has already paid. You can cancel or refund from the order page.', 'paid');
const stillPaying = () => new PhoneOrderError('The customer’s payment is being confirmed. Wait a minute and try again.', 'paying');
const cannotTell = () => new PhoneOrderError('Razorpay did not answer, so we cannot tell whether the customer is paying. Wait a minute and try again.', 'paying');

export type { PhoneOrderStaff as Staff } from './tenancy';

// ── Input ────────────────────────────────────────────────────────────────────

const Id = z.string().min(1).max(64);
const Line = z.union([
  z.object({ menuItemId: Id, variantId: Id.nullish(), optionIds: z.array(Id).max(50).optional(), quantity: z.number().int().positive().max(50), notes: z.string().trim().max(200).optional() }),
  z.object({ comboId: Id, quantity: z.number().int().positive().max(50), notes: z.string().trim().max(200).optional() }),
]);
const Address = z.object({
  line1: z.string().trim().min(2).max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  floor: z.string().trim().max(60).optional(),
  instructions: z.string().trim().max(300).optional(),
  city: z.string().trim().max(60).optional(),
  state: z.string().trim().max(60).optional(),
  postalCode: z.string().trim().max(12).optional(),
  label: z.string().trim().max(40).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const Cart = z.object({
  branchId: Id,
  fulfillmentType: z.enum(['PICKUP', 'DELIVERY']),
  address: Address.optional(),
  addressId: Id.optional(),
  lines: z.array(Line).min(1, 'Add at least one dish.').max(100),
  couponCode: z.string().trim().max(40).optional(),
  scheduledFor: z.string().datetime({ offset: true }).nullish(),
});
/** No dishes yet is fine: staff check the delivery area first. */
export const PhoneQuoteBody = Cart.extend({ lines: z.array(Line).max(100), phone: z.string().max(20).optional(), phoneOrderId: Id.optional() });
export const ExpiryBody = z.number().int().refine((n) => [...EXPIRY_CHOICES, SCHEDULED_EXPIRY_MIN].includes(n), 'Choose 10, 20, 30 or 60 minutes.');
export const PhoneOrderBody = Cart.extend({
  phone: z.string().max(20),
  callerName: z.string().trim().min(1, 'Enter the caller’s name.').max(80),
  notes: z.string().trim().max(500).optional(),
  clientRequestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  expiresInMin: ExpiryBody.optional(),
  /** Staff saw that the number already has an unpaid order here and want another one. */
  allowSecond: z.boolean().optional(),
});
type CartInput = z.infer<typeof Cart>;
type OrderInput = z.infer<typeof PhoneOrderBody>;

const itemsOf = (lines: CartInput['lines']) =>
  lines.map((l) => ('menuItemId' in l ? { menuItemId: l.menuItemId, selectedVariantId: l.variantId, selectedModifierOptionIds: l.optionIds, quantity: l.quantity, notes: l.notes } : l));

function phoneOf(raw: string): string {
  const phone = toIndianMobileE164(raw);
  if (!phone) throw new PhoneOrderError('Enter a valid 10-digit Indian mobile number.', 'bad_phone', 400);
  return phone;
}

// ── The caller ───────────────────────────────────────────────────────────────

/** Orders through which this restaurant already knows a customer: taken by it on the phone, or that reached its kitchen. */
const servedBy = (restaurantId: string, customerId: string) =>
  ({
    customerId,
    branch: { restaurantId },
    OR: [{ source: 'PHONE' }, { statusEvents: { some: { status: 'RECEIVED' } } }],
  }) satisfies Prisma.OrderWhereInput;

const canOrder = (u: { role: Role; suspendedAt: Date | null; deletedAt: Date | null }) => u.role === Role.CUSTOMER && !u.suspendedAt && !u.deletedAt;

const addressLine = (a: { line1: string; line2: string | null; landmark: string | null; city: string }) => [a.line1, a.line2, a.landmark, a.city].filter(Boolean).join(', ');
const savedAddress = (a: Prisma.AddressGetPayload<object>): PhoneOrderSavedAddress => ({ id: a.id, label: a.labelName ?? a.label, line: addressLine(a), lat: a.latitude, lng: a.longitude });

/** An address the restaurant may use for this caller: one it has delivered to, or was given on a call. */
async function knownAddress(restaurantId: string, customerId: string, addressId: string) {
  return prisma.address.findFirst({ where: { id: addressId, userId: customerId, orders: { some: servedBy(restaurantId, customerId) } } });
}

async function pastLines(o: { id: string; customerId: string; items: { name: string; quantity: number; isFreebie: boolean }[] }, at?: Date): Promise<PhoneOrderPastLine[]> {
  const again = await buildReorder(o.id, o.customerId, at);
  return [
    ...(again?.lines ?? []).map((l) => ({
      menuItemId: l.kind === 'item' ? l.refId : null,
      comboId: l.kind === 'combo' ? l.refId : null,
      variantId: l.selectedVariantId ?? null,
      optionIds: l.selectedModifierOptionIds ?? [],
      options: [l.variantName, l.modifiersSummary].filter(Boolean).join(', ') || null,
      quantity: l.quantity,
      notes: l.notes ?? null,
      name: l.name,
      unitPrice: l.unitPrice,
      available: true,
    })),
    ...(again?.skipped ?? []).map((name) => ({
      menuItemId: null, comboId: null, variantId: null, optionIds: [], options: null, notes: null, name, unitPrice: 0, available: false,
      quantity: o.items.find((i) => i.name === name)?.quantity ?? 1,
    })),
  ];
}

/** What this restaurant knows about a number. Somebody it has never served looks exactly like nobody. */
export async function lookupCaller(staff: Staff, rawPhone: string): Promise<PhoneOrderCaller> {
  const phone = phoneOf(rawPhone);
  const user = await findUserByPhone(phone);
  const nobody: PhoneOrderCaller = { known: false, name: null, addresses: [], recentOrders: [], openPhoneOrder: null };
  await audit('phone_order.caller_lookup', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', after: { phone: maskPhone(phone) } });
  if (!user || !canOrder(user)) return nobody;
  const orders = await prisma.order.findMany({
    where: servedBy(staff.restaurantId, user.id),
    orderBy: { placedAt: 'desc' },
    take: 50,
    include: { address: true, phoneOrder: { select: { id: true, callerName: true, closedReason: true } }, statusEvents: { where: { status: 'RECEIVED' }, take: 1 }, items: true },
  });
  if (!orders.length) return nobody;

  const cooked = orders.filter((o) => o.statusEvents.length > 0);
  const addresses = new Map(orders.filter((o) => o.address?.userId === user.id).map((o) => [o.addressId!, savedAddress(o.address!)]));
  const recentOrders = [];
  for (const o of cooked.slice(0, 5)) recentOrders.push({ id: o.id, code: o.code, placedAt: o.placedAt.toISOString(), total: Number(o.total), items: await pastLines(o) });
  const isTest = await inTestMode();
  const open = orders.find((o) => o.isTest === isTest && o.phoneOrder && !o.phoneOrder.closedReason && (isUnpaid(o.status) || o.cancelReason === PHONE_ORDER_CHANGED));
  return {
    known: true,
    // The name on their account only when they ordered here themselves; otherwise the one they gave on a call.
    name: orders.find((o) => o.phoneOrder)?.phoneOrder?.callerName ?? (cooked.some((o) => o.source === 'ONLINE') ? user.name : null),
    addresses: [...addresses.values()].slice(0, 5),
    recentOrders,
    openPhoneOrder: open ? await getRow(staff, open.phoneOrder!.id) : null,
  };
}

/** The caller's account, made on their first phone order. Their own first sign-in still counts as a new sign-up. */
async function customerFor(phone: string, name: string) {
  const usable = (u: NonNullable<Awaited<ReturnType<typeof findUserByPhone>>>) => {
    if (!canOrder(u)) throw new PhoneOrderError('We cannot take a phone order for this number. Please use another number.', 'number_refused', 400);
    return u;
  };
  const existing = await findUserByPhone(phone);
  if (existing) return usable(existing);
  try {
    return await prisma.user.create({ data: { phone, name, role: Role.CUSTOMER, createdByPhoneOrder: true } });
  } catch (e) {
    const raced = await findUserByPhone(phone); // they signed up, or another branch took their call, a moment ago
    if (!raced) throw e;
    return usable(raced);
  }
}

// ── Menu and price ───────────────────────────────────────────────────────────

async function branchOf(staff: Staff, branchId: string) {
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, restaurantId: staff.restaurantId },
    include: { hours: true, restaurant: { select: { status: true, selfPickupEnabled: true, scheduledOrdersEnabled: true, allowFreebies: true } } },
  });
  if (!branch) throw new PhoneOrderError('Branch not found.', 'branch_not_found', 404);
  return branch;
}

/** `scheduledFor`: the time the caller wants, as the address carries it; the dishes served then can be added. */
export async function phoneMenu(staff: Staff, branchId: string, scheduledFor?: string | null) {
  const branch = await branchOf(staff, branchId);
  const now = new Date();
  const wanted = scheduledFor ? new Date(scheduledFor) : null;
  const at = servingTime(wanted && !Number.isNaN(wanted.getTime()) ? wanted : null, now);
  const { loadRulesForRestaurant, priceForCombo, priceForItem } = await import('./happy-hours');
  const [rules, categories, combos] = await Promise.all([
    loadRulesForRestaurant(staff.restaurantId, now),
    prisma.category.findMany({
      where: { branchId, isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        availabilities: true,
        menuItems: {
          where: hasPriceWhere,
          orderBy: { sortOrder: 'asc' },
          include: { availabilities: true, variants: { orderBy: { sortOrder: 'asc' } }, modifierGroups: { orderBy: { sortOrder: 'asc' }, include: { options: { orderBy: { sortOrder: 'asc' } } } } },
        },
      },
    }),
    prisma.combo.findMany({ where: { branchId }, orderBy: { sortOrder: 'asc' }, include: { items: { include: { menuItem: { select: { name: true, isAvailable: true } } } } } }),
  ]);
  const itemPrice = (m: { id: string; categoryId: string }, price: Prisma.Decimal) => priceForItem({ id: m.id, categoryId: m.categoryId, price: Number(price) }, rules, now).effectivePrice;
  return {
    branch: { id: branch.id, name: branch.name, open: !(await branchClosed(branch, null, now)), pickup: branch.restaurant.selfPickupEnabled, delivery: true, later: branch.restaurant.scheduledOrdersEnabled },
    categories: categories.map((c) => {
      const hours = (m: (typeof c.menuItems)[number]) => {
        const label = servedAtTime(m, c, at).available ? null : at > now ? 'Not served at the chosen time' : formatNextOpenLabel(servedAtTime(m, c, now), now) ?? 'Not available now';
        return { isAvailable: m.isAvailable && !label, notServed: m.isAvailable ? label : null };
      };
      return {
        id: c.id,
        name: c.name,
        items: c.menuItems.map((m) => ({
          id: m.id, name: m.name, price: itemPrice(m, m.price), isVeg: m.isVeg, ...hours(m), description: m.description, imageUrl: m.imageUrl, spicyLevel: m.spicyLevel,
          variants: m.variants.map((v) => ({ id: v.id, name: v.name, price: itemPrice(m, v.price), isDefault: v.isDefault, isAvailable: v.isAvailable })),
          modifierGroups: m.modifierGroups.map((g) => ({
            id: g.id, name: g.name, minSelect: g.minSelect, maxSelect: g.maxSelect, required: g.required,
            options: g.options.map((x) => ({ id: x.id, name: x.name, priceDelta: Number(x.priceDelta), isDefault: x.isDefault, isAvailable: x.isAvailable })),
          })),
        })),
      };
    }),
    combos: combos.map((c) => ({
      id: c.id, name: c.name, description: c.description, imageUrl: c.imageUrl, price: priceForCombo({ id: c.id, price: Number(c.price) }, rules, now).effectivePrice,
      isAvailable: isComboOrderable(c), items: c.items.map((i) => ({ name: i.menuItem.name, quantity: i.quantity })),
    })),
  };
}

/** The order a changed one takes the place of. */
type Replaced = { id: string; isTest: boolean };
/** A caller who was told a real price must not end up with a test order, or the other way round. */
const modeChangedMessage = (wasTest: boolean) =>
  wasTest ? 'This is a test order, but Flavrly takes real orders now. Cancel it and start a new one.' : 'This is a real order, but Flavrly is in test mode now. It can be changed again when test mode is off.';

/** The price and every reason the order could not be placed. */
async function price(staff: Staff, input: CartInput, customerId: string | null, replaces?: Replaced): Promise<PhoneOrderQuote> {
  const branch = await branchOf(staff, input.branchId);
  const problems: string[] = [];
  if (replaces && replaces.isTest !== (await inTestMode())) problems.push(modeChangedMessage(replaces.isTest));
  const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : null;
  if (!(await phonePaymentsAvailable(staff.restaurantId))) problems.push(NO_PHONE_PAYMENTS);
  if (scheduledFor && !branch.restaurant.scheduledOrdersEnabled) problems.push('Scheduled orders are switched off for this restaurant.');
  if (scheduledFor && scheduledFor <= new Date()) problems.push('The chosen time has passed.');
  const closed = await branchClosed(branch, scheduledFor);
  if (closed) problems.push(closed);
  const delivery = input.fulfillmentType === 'DELIVERY';
  if (!delivery && !branch.restaurant.selfPickupEnabled) problems.push('Self-pickup is switched off for this restaurant.');

  const saved = delivery && input.addressId ? customerId && (await knownAddress(staff.restaurantId, customerId, input.addressId)) : null;
  if (delivery && input.addressId && !saved) problems.push('That saved address could not be found. Enter the address again.');
  const address = saved || (delivery && input.address ? { latitude: input.address.lat, longitude: input.address.lng, postalCode: input.address.postalCode } : null);

  const dishIds = input.lines.flatMap((l) => ('menuItemId' in l ? [l.menuItemId] : []));
  const comboIds = input.lines.flatMap((l) => ('comboId' in l ? [l.comboId] : []));
  const [dishes, combos] = await Promise.all([
    prisma.menuItem.findMany({ where: { id: { in: dishIds }, branchId: branch.id }, select: { name: true, availabilities: true, category: { include: { availabilities: true } } } }),
    prisma.combo.findMany({ where: { id: { in: comboIds }, branchId: branch.id }, select: { name: true, items: { select: { menuItem: { select: { name: true, isAvailable: true } } } } } }),
  ]);
  const now = new Date();
  const servedAt = servingTime(scheduledFor, now);
  for (const d of dishes) if (!servedAtTime(d, d.category, servedAt).available) problems.push(notServedMessage(d.name, servedAt, now));
  for (const c of combos) {
    const gone = c.items.find((i) => !i.menuItem.isAvailable);
    if (gone) problems.push(`${c.name} cannot be ordered: ${gone.menuItem.name} is sold out.`);
    else if (c.items.length < 2) problems.push(`${c.name} is sold out.`); // its dishes were deleted
  }

  const q = await quoteCart({
    branchId: branch.id, items: itemsOf(input.lines), fulfillmentType: input.fulfillmentType, couponCode: input.couponCode || undefined,
    customerId, address, phoneOrder: true, exceptOrderId: replaces?.id,
  });
  if ('error' in q) return { subtotal: 0, discount: 0, delivery: 0, packing: 0, tax: 0, total: 0, minOrderShort: 0, gift: null, serviceable: null, distanceKm: null, etaMin: null, problems: [...problems, q.error!] };

  const empty = !input.lines.length;
  const tooSmall = q.zoneBlock?.reason === 'MIN_ORDER_NOT_MET';
  // Too small is said by minOrderShort, with the amount that is missing.
  if (q.zoneBlock && !tooSmall) problems.push(`${q.zoneBlock.message[0]!.toUpperCase()}${q.zoneBlock.message.slice(1).replace(/\.$/, '')}.`);
  if (input.couponCode && !empty) {
    const offer = await prisma.offer.findFirst({ where: { code: { equals: input.couponCode.toUpperCase() } }, select: { id: true } });
    if (!q.couponApplied && !q.offerBreakdown.some((o) => o.id === offer?.id)) problems.push('This code does not apply to this order.');
  }
  if (!empty && Math.round(q.total * 100) < RAZORPAY_MIN_PAISE) problems.push(ONLINE_MIN_MESSAGE);
  // The same rule as in placeOrder, so staff can read the free dish to the customer.
  const gift = empty ? null : await resolveQualifyingFreebie(branch.id, q.subtotal, branch.restaurant.allowFreebies);
  const minOrder = (q.zoneBlock?.minOrderPaise ?? q.zone?.minOrderPaise ?? 0) / 100;
  return {
    subtotal: q.subtotal, discount: q.discountAmount, delivery: q.deliveryFee, packing: q.packagingFee, tax: q.taxAmount, total: q.total,
    minOrderShort: Math.max(0, Math.round((minOrder - q.subtotal) * 100) / 100),
    gift: gift?.itemName ?? null,
    serviceable: address ? !q.zoneBlock || tooSmall : null,
    distanceKm: address ? q.distanceKm : null,
    etaMin: q.zone?.etaMinutes ?? null,
    problems,
  };
}

export async function quotePhoneOrder(staff: Staff, input: z.infer<typeof PhoneQuoteBody>): Promise<PhoneOrderQuote> {
  const user = input.phone ? await findUserByPhone(phoneOf(input.phone)) : null;
  const replaces = input.phoneOrderId ? await loadOwn(staff, input.phoneOrderId) : null;
  return price(staff, input, user && canOrder(user) ? user.id : null, replaces?.order);
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const ROW = {
  order: {
    include: {
      items: true,
      payments: true,
      refunds: { select: { paymentId: true, status: true } },
      customer: { select: { id: true, phone: true } },
      address: true,
      statusEvents: { where: { status: 'RECEIVED' }, orderBy: { createdAt: 'asc' }, take: 1 },
      couponRedemption: { select: { coupon: { select: { code: true } } } },
      offerRedemptions: { select: { offer: { select: { code: true } } } },
      branch: { select: { restaurant: { select: { name: true } } } },
    },
  },
} satisfies Prisma.PhoneOrderInclude;
export type LoadedPhoneOrder = Prisma.PhoneOrderGetPayload<{ include: typeof ROW }>;

export const loadPhoneOrder = (where: Prisma.PhoneOrderWhereUniqueInput) => prisma.phoneOrder.findUnique({ where, include: ROW });

async function loadOwn(staff: Staff, id: string): Promise<LoadedPhoneOrder> {
  const p = await loadPhoneOrder({ id });
  if (!p || p.restaurantId !== staff.restaurantId) throw notFound();
  return p;
}

export const isUnpaid = (s: OrderStatus) => s === OrderStatus.PAYMENT_PENDING || s === OrderStatus.PAYMENT_FAILED;
/** Closed to be replaced, but the changed order is not saved: staff can save it again or cancel. */
export const isChanging = (p: LoadedPhoneOrder) => !p.closedReason && !isUnpaid(p.order.status) && p.order.cancelReason === PHONE_ORDER_CHANGED;

/** Where money stands that did not pay for the order, or that was given back later. */
export function refundState(p: LoadedPhoneOrder): MoneyBackState | null {
  const { payments, refunds, status } = p.order;
  const taken = payments.some((x) => x.status === 'CAPTURED' && !x.extraCapturedAt);
  const back = payments.some((x) => x.extraCapturedAt || x.status === 'REFUNDED') || refunds.length > 0 || (taken && status.startsWith('CANCELLED'));
  return back ? moneyBack(payments, refunds) : null;
}

/** Money is with the bank, or arrived and is about to start the order. */
export const isConfirming = (p: LoadedPhoneOrder) => isUnpaid(p.order.status) && p.order.payments.some((x) => x.status === 'AUTHORIZED' || x.status === 'CAPTURED');

const WINDOW_OPEN_MS = 5 * 60_000;
const REFUND_WORDS: Record<MoneyBackState, string> = {
  REFUNDING: 'The customer’s money is being sent back.',
  REFUND_SENT: 'The customer’s money was sent back.',
  NOT_REFUNDED: 'The customer’s money has not been sent back yet. Open the order to refund it.',
};

async function toRow(p: LoadedPhoneOrder, razorpayTexts?: boolean): Promise<PhoneOrderRow> {
  const now = new Date();
  const senders = phoneOrderSenders();
  const taker = await prisma.user.findUnique({ where: { id: p.createdById }, select: { name: true, role: true } });
  const o = p.order;
  const phone = o.customer.phone ?? '';
  const changing = isChanging(p);
  const paidAt = o.statusEvents[0]?.createdAt ?? null;
  const confirming = isConfirming(p);
  const stage = phoneOrderStage({
    closedReason: p.closedReason, orderStatus: o.status, paidAt, changing, openedAt: p.openedAt, sendCount: p.sendCount, expiresAt: p.expiresAt,
    paying: confirming || (isUnpaid(o.status) && o.payments.some((x) => x.status === 'PENDING' && !isLinkRow(x) && now.getTime() - x.createdAt.getTime() < WINDOW_OPEN_MS)),
  }, now);
  const live = !p.closedReason && (isUnpaid(o.status) || changing);
  const refund = refundState(p);
  // Once paid, the link opens the customer's own receipt, so it is no longer handed to staff.
  const link = paidAt ? '' : payLink(phoneOrderToken(p.id));
  const vars = { restaurantName: o.branch.restaurant.name, code: o.code, total: Number(o.total), expiresAt: p.expiresAt, link };
  const message = phoneOrderMessage(vars);
  return {
    id: p.id, orderId: o.id, code: o.code, branchId: p.branchId, phone, callerName: p.callerName, total: Number(o.total),
    itemsSummary: o.items.map((i) => `${i.quantity} x ${itemLabel(i)}`).join(', '),
    fulfillmentType: o.fulfillmentType, scheduledFor: o.scheduledFor?.toISOString() ?? null, stage, orderStatus: o.status,
    expiresAt: p.expiresAt.toISOString(), sendCount: p.sendCount, lastSentAt: p.lastSentAt?.toISOString() ?? null, openedAt: p.openedAt?.toISOString() ?? null, paidAt: paidAt?.toISOString() ?? null,
    link, message, whatsappUrl: whatsappUrl(phone, message), smsUrl: smsUrl(phone, message), 
    canAutoSend: { sms: senders.sms || (!o.isTest && (razorpayTexts ?? !!(await linkTextAccount(p.restaurantId, false)))), whatsapp: senders.whatsapp },
    text: linkTextState(o.payments, now.getTime()),
    takenBy: { name: taker?.name ?? 'Staff', role: taker?.role === Role.ADMIN_ASSIST ? 'ADMIN_ASSIST' : 'ADMIN' },
    canEdit: live && !confirming, canCancel: live && !confirming, refund,
    problem: refund ? REFUND_WORDS[refund]
      : changing ? 'The change was not saved. Change the order again, or cancel it.'
      : live && !confirming && p.expiresAt > now ? await orderUnavailable(o.id, now)
      : null,
  };
}

const getRow = async (staff: Staff, id: string) => toRow(await loadOwn(staff, id));

/** Everything still open, and today's. */
export async function listPhoneOrders(staff: Staff): Promise<PhoneOrderRow[]> {
  const rows = await prisma.phoneOrder.findMany({
    where: { restaurantId: staff.restaurantId, OR: [{ closedReason: null, order: { status: { in: ['PAYMENT_PENDING', 'PAYMENT_FAILED'] } } }, { createdAt: { gte: istStartOfDay() } }] },
    include: ROW,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const texts = !!(await linkTextAccount(staff.restaurantId, false));
  const look = () => lookForLinkPayments(rows);
  try {
    after(look);
  } catch {
    await look(); // no request scope to outlive (tests)
  }
  return Promise.all(rows.map((p) => toRow(p, texts)));
}

const LIST_CHECK_MS = 20_000;

/** The open list helps find payments on texted pages. The answer does not wait for Razorpay: the next one shows the change. */
async function lookForLinkPayments(rows: LoadedPhoneOrder[]): Promise<void> {
  const old = new Date(Date.now() - LIST_CHECK_MS);
  const due = rows.filter((p) => isUnpaid(p.order.status)).flatMap((p) => p.order.payments).filter((x) => isLinkRow(x) && x.status !== 'FAILED' && x.updatedAt < old);
  for (const { id } of due.slice(0, 5)) {
    const mine = await prisma.payment.updateMany({ where: { id, updatedAt: { lt: old } }, data: { updatedAt: new Date() } });
    if (mine.count) await checkPaymentLink(id, 'phone-list').catch((e) => log.warn({ paymentId: id, err: (e as Error).name }, 'phone list: payment link not checked'));
  }
}

export async function phoneOrderDetail(staff: Staff, id: string): Promise<PhoneOrderDetail> {
  const p = await loadOwn(staff, id);
  const o = p.order;
  return {
    phoneOrder: await toRow(p),
    draft: {
      branchId: o.branchId,
      fulfillmentType: o.fulfillmentType === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
      addressId: o.addressId,
      address: o.address && savedAddress(o.address),
      lines: await pastLines(o, servingTime(o.scheduledFor)),
      notes: o.customerNotes,
      scheduledFor: o.scheduledFor?.toISOString() ?? null,
      couponCode: o.couponRedemption?.coupon.code ?? o.offerRedemptions.find((r) => r.offer.code)?.offer.code ?? null,
    },
  };
}

// ── Create and change ────────────────────────────────────────────────────────

const PER_NUMBER_PER_DAY = 10;
const PER_RESTAURANT_PER_HOUR = 60;

function expiryFor(minutes: number, scheduledFor: Date | null, now = new Date()): Date {
  if (minutes === SCHEDULED_EXPIRY_MIN && !scheduledFor) throw new PhoneOrderError('Two hours to pay is only for scheduled orders.', 'bad_expiry', 400);
  const end = new Date(now.getTime() + minutes * 60_000);
  return scheduledFor && scheduledFor < end ? scheduledFor : end;
}

/** Same id and same order: the same request, sent again after a lost answer. */
const requestKey = ({ clientRequestId, allowSecond: _asked, ...body }: OrderInput) => `${clientRequestId}.${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32)}`;

async function place(staff: Staff, input: OrderInput, customer: { id: string }, save: (tx: Prisma.TransactionClient, orderId: string) => Promise<void>, expectTest?: boolean) {
  let addressId = input.fulfillmentType === 'DELIVERY' ? input.addressId : undefined;
  let made: string | null = null;
  if (input.fulfillmentType === 'DELIVERY' && !addressId) {
    if (!input.address) throw new PhoneOrderError('Add the delivery address first.', 'address_required', 400);
    const { lat, lng, label, city, postalCode, ...a } = input.address;
    const branch = await branchOf(staff, input.branchId);
    made = addressId = (await prisma.address.create({
      data: { ...a, userId: customer.id, label: label || 'Phone order', city: city || branch.city, postalCode: postalCode ?? '', latitude: lat, longitude: lng },
    })).id;
  }
  try {
    const { order } = await placeOrder({
      branchId: input.branchId, customerId: customer.id, addressId, items: itemsOf(input.lines), couponCode: input.couponCode || undefined, offerCode: input.couponCode || undefined,
      paymentMethod: 'RAZORPAY', customerNotes: input.notes || undefined, fulfillmentType: input.fulfillmentType, scheduledFor: input.scheduledFor,
      clientRequestId: requestKey(input), expectTest, phone: { staffId: staff.userId, save },
    });
    return order;
  } catch (e) {
    if (made) await prisma.address.deleteMany({ where: { id: made, orders: { none: {} } } });
    if (e instanceof CheckoutRejectedError || e instanceof BenefitUnavailableError || e instanceof MenuSelectionError) {
      throw new PhoneOrderError(e.message.replace(/^[A-Z_]+: /, ''), 'rejected', 400);
    }
    throw e;
  }
}

async function announce(p: { id: string; branchId: string; restaurantId: string }) {
  publishPhoneOrder(p.id, p.branchId, await groupRootIdFor(p.restaurantId));
}

const refuseProblems = async (staff: Staff, input: OrderInput, customerId: string | null, replaces?: Replaced) => {
  const { problems } = await price(staff, input, customerId, replaces);
  if (problems[0]) throw new PhoneOrderError(problems[0], 'rejected', 400);
};

/** An unpaid phone order of this number at this branch, also one whose change was not saved. A test order never stands in the way of a real one. */
const openOrder = (db: Prisma.TransactionClient, customerId: string, branchId: string, isTest: boolean) =>
  db.phoneOrder.findFirst({
    where: { branchId, closedReason: null, order: { customerId, isTest, OR: [{ status: { in: ['PAYMENT_PENDING', 'PAYMENT_FAILED'] } }, { cancelReason: PHONE_ORDER_CHANGED }] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
const secondOrder = (row?: PhoneOrderRow) => new PhoneOrderError('This number already has an unpaid phone order.', 'open_order_exists', 409, row);

export async function createPhoneOrder(staff: Staff, input: OrderInput): Promise<PhoneOrderRow> {
  const phone = phoneOf(input.phone);
  await branchOf(staff, input.branchId); // before any answer that depends on orders at that branch
  const known = await findUserByPhone(phone);
  if (known) await customerFor(phone, input.callerName); // refuses staff, rider and blocked numbers before anything is said about the order
  const repeated = async () => {
    const user = await findUserByPhone(phone);
    const order = user && (await prisma.order.findUnique({
      where: { customerId_clientRequestId: { customerId: user.id, clientRequestId: requestKey(input) } },
      select: { phoneOrder: { select: { id: true, restaurantId: true } } },
    }));
    if (!order) return null;
    if (order.phoneOrder?.restaurantId !== staff.restaurantId) throw new PhoneOrderError('This order was already saved and changed since. Refresh the list.', 'already_changed');
    return getRow(staff, order.phoneOrder.id);
  };
  const earlier = await repeated();
  if (earlier) return earlier;

  const isTest = await inTestMode();
  const open = known && !input.allowSecond && (await openOrder(prisma, known.id, input.branchId, isTest));
  if (open) throw secondOrder(await getRow(staff, open.id));

  const now = new Date();
  const [thisHour, today] = await Promise.all([
    prisma.phoneOrder.count({ where: { restaurantId: staff.restaurantId, order: { isTest }, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } }),
    known ? prisma.phoneOrder.count({ where: { order: { customerId: known.id, isTest }, createdAt: { gt: new Date(now.getTime() - 86_400_000) } } }) : 0,
  ]);
  if (thisHour >= PER_RESTAURANT_PER_HOUR || today >= PER_NUMBER_PER_DAY) {
    throw new PhoneOrderError(today >= PER_NUMBER_PER_DAY ? 'This number has had too many phone orders today.' : 'Too many phone orders in the last hour. Please try again later.', 'too_many', 429);
  }
  const expiresAt = expiryFor(input.expiresInMin ?? DEFAULT_EXPIRY_MIN, input.scheduledFor ? new Date(input.scheduledFor) : null, now);
  await refuseProblems(staff, input, known?.id ?? null);

  const customer = await customerFor(phone, input.callerName);
  const id = randomUUID();
  try {
    await place(staff, input, customer, async (tx, orderId) => {
      if (!input.allowSecond) {
        // Two different saves for one number at the same moment: the second waits here, then sees the first.
        // Not a lock on the user row: both orders already hold a share of it, so they would block each other.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`phone-order:${customer.id}`}))`;
        if (await openOrder(tx, customer.id, input.branchId, isTest)) throw secondOrder();
      }
      await tx.phoneOrder.create({
        data: { id, orderId, restaurantId: staff.restaurantId, branchId: input.branchId, callerName: input.callerName, tokenHash: phoneTokenHash(phoneOrderToken(id)), expiresAt, createdById: staff.userId },
      });
    }, isTest);
  } catch (e) {
    const first = await repeated(); // two identical requests at once: the database let one through
    if (first) return first;
    const other = e instanceof PhoneOrderError && e.reason === 'open_order_exists' && (await openOrder(prisma, customer.id, input.branchId, isTest));
    throw other ? secondOrder(await getRow(staff, other.id)) : e;
  }
  const row = await getRow(staff, id);
  await audit('phone_order.create', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: id, after: { orderId: row.orderId, code: row.code, total: row.total, phone: maskPhone(phone) } });
  await announce({ id, branchId: input.branchId, restaurantId: staff.restaurantId });
  return sendOnSave(staff, id);
}

/** Throws unless Razorpay itself says that nobody is paying or has paid this order. */
export async function refuseIfMoneyMoving(orderId: string): Promise<void> {
  for (const p of await prisma.payment.findMany({ where: { orderId } })) {
    if (p.status === 'CAPTURED') throw alreadyPaid();
    if (p.providerName !== 'razorpay') continue;
    const { state } = await reconcileRazorpayPayment(p.id, 'phone-order');
    if (state === 'CAPTURED') throw alreadyPaid();
    if (state !== 'UNPAID') throw state === 'UNKNOWN' ? cannotTell() : stillPaying();
  }
}

/** Ends the unpaid order. If money arrived in the same moment, one of the two wins: here that shows as "already paid". */
export async function closeUnpaid(p: LoadedPhoneOrder, next: OrderStatus, opts: { note: string; actorId?: string; closed?: PhoneOrderClosedReason }): Promise<void> {
  await refuseIfMoneyMoving(p.orderId);
  if (!(await closePaymentLinks(p.orderId, () => refuseIfMoneyMoving(p.orderId)))) throw cannotTell();
  try {
    await transitionOrder(p.orderId, next, { from: p.order.status, note: opts.note, actorId: opts.actorId, phoneClosed: opts.closed });
  } catch (e) {
    if (e instanceof OrderTransitionError) throw new PhoneOrderError('This order has just changed. Refresh to see what happened.', 'changed');
    throw e;
  }
}

function assertOpen(p: LoadedPhoneOrder): void {
  if (p.closedReason) throw new PhoneOrderError('This phone order is closed. Start a new one.', 'closed');
  if (isUnpaid(p.order.status) || isChanging(p)) return;
  throw p.order.statusEvents.length ? alreadyPaid() : new PhoneOrderError('This phone order is closed. Start a new one.', 'closed');
}

/** Replaces the unpaid order by a new one behind the same link. Money still sent to the old one goes back. */
export async function updatePhoneOrder(staff: Staff, id: string, input: OrderInput): Promise<PhoneOrderRow> {
  const p = await loadOwn(staff, id);
  if (p.order.clientRequestId === requestKey(input)) return toRow(p);
  assertOpen(p);
  if (phoneOf(input.phone) !== toIndianMobileE164(p.order.customer.phone)) {
    throw new PhoneOrderError('The phone number cannot be changed. Cancel this order and start a new one.', 'phone_changed', 400);
  }
  const expiresAt = expiryFor(input.expiresInMin ?? DEFAULT_EXPIRY_MIN, input.scheduledFor ? new Date(input.scheduledFor) : null);
  if (input.fulfillmentType === 'DELIVERY' && !input.addressId && !input.address) throw new PhoneOrderError('Add the delivery address first.', 'address_required', 400);
  await refuseProblems(staff, input, p.order.customerId, p.order);

  if (!isChanging(p)) await closeUnpaid(p, OrderStatus.CANCELLED_BY_ADMIN, { note: PHONE_ORDER_CHANGED, actorId: staff.userId });
  const order = await place(staff, input, p.order.customer, async (tx, orderId) => {
    const moved = await tx.phoneOrder.updateMany({
      where: { id, orderId: p.orderId, closedReason: null },
      data: { orderId, branchId: input.branchId, callerName: input.callerName, expiresAt, sendCount: 0, lastSentAt: null, openedAt: null },
    });
    if (moved.count !== 1) throw new PhoneOrderError('Somebody else has just changed this order. Refresh to see it.', 'changed');
  }, p.order.isTest);
  await audit('phone_order.update', {
    actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: id,
    before: { orderId: p.orderId, total: Number(p.order.total) }, after: { orderId: order.id, total: Number(order.total) },
  });
  await announce({ id, branchId: input.branchId, restaurantId: staff.restaurantId });
  return sendOnSave(staff, id);
}

export async function cancelPhoneOrder(staff: Staff, id: string): Promise<PhoneOrderRow> {
  const p = await loadOwn(staff, id);
  if (p.closedReason === 'CANCELLED') return toRow(p);
  assertOpen(p);
  if (isChanging(p)) await prisma.phoneOrder.updateMany({ where: { id, orderId: p.orderId, closedReason: null }, data: { closedReason: 'CANCELLED' } });
  else await closeUnpaid(p, OrderStatus.CANCELLED_BY_ADMIN, { note: 'Phone order cancelled by the restaurant before payment', actorId: staff.userId, closed: 'CANCELLED' });
  await audit('phone_order.cancel', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: id, after: { orderId: p.orderId } });
  await announce(p);
  return getRow(staff, id);
}

// ── The link ─────────────────────────────────────────────────────────────────

const MAX_OPEN_MS = 4 * 3_600_000; // the price is fixed while the link is open

export async function extendPhoneOrder(staff: Staff, id: string, minutes = DEFAULT_EXPIRY_MIN): Promise<PhoneOrderRow> {
  const p = await loadOwn(staff, id);
  assertOpen(p);
  if (isChanging(p)) throw new PhoneOrderError('Save the changed order first.', 'changed');
  const wanted = expiryFor(minutes, p.order.scheduledFor);
  const latest = new Date(p.order.createdAt.getTime() + MAX_OPEN_MS);
  const expiresAt = new Date(Math.max(p.expiresAt.getTime(), Math.min(wanted.getTime(), latest.getTime())));
  if (expiresAt <= new Date()) throw new PhoneOrderError('This order is too old to extend. Start a new one.', 'too_old');
  const { count } = await prisma.phoneOrder.updateMany({ where: { id, orderId: p.orderId, closedReason: null, order: { status: p.order.status } }, data: { expiresAt } });
  if (!count) throw new PhoneOrderError('This order has just changed. Refresh to see what happened.', 'changed');
  await audit('phone_order.extend', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: id, before: { expiresAt: p.expiresAt }, after: { expiresAt } });
  await extendPaymentLinks(p.orderId, expiresAt);
  await announce(p);
  return getRow(staff, id);
}

function assertSendable(p: LoadedPhoneOrder): void {
  assertOpen(p);
  if (isChanging(p)) throw new PhoneOrderError('Save the changed order first.', 'changed');
  if (p.expiresAt <= new Date()) throw new PhoneOrderError('The time to pay has ended. Give more time first.', 'expired');
}

/** Staff sent the link from their own phone. It cannot be stopped from here, so it is only written down. */
export async function markPhoneOrderSent(staff: Staff, id: string, channel: string): Promise<PhoneOrderRow> {
  const p = await loadOwn(staff, id);
  assertSendable(p);
  await prisma.phoneOrder.updateMany({ where: { id }, data: { sendCount: { increment: 1 }, lastSentAt: new Date() } });
  await audit('phone_order.send', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: id, after: { channel, automatic: false } });
  await announce(p);
  return getRow(staff, id);
}

type Channel = 'SMS' | 'WHATSAPP';

async function deliver(p: LoadedPhoneOrder, channel: Channel): Promise<boolean> {
  const row = await toRow(p);
  const restaurantName = p.order.branch.restaurant.name;
  const razorpay = channel === 'SMS' ? await linkTextAccount(p.restaurantId, p.order.isTest) : null;
  if (razorpay) {
    return textPaymentLink(razorpay, {
      orderId: p.orderId, code: row.code, total: p.order.total, restaurantName, phone: row.phone, expiresAt: p.expiresAt,
      callbackUrl: `${razorpaySiteUrl()}/api/pay/return?t=${phoneOrderToken(p.id)}`,
    });
  }
  const message = { to: row.phone, body: row.message, template: 'phone-order.pay', userId: p.order.customer.id };
  // Without the restaurant id: the approved templates belong to Flavrly's own account, not to the restaurant's.
  const sent = channel === 'SMS'
    ? await notify.sms(message)
    : await notify.whatsapp({ ...message, whatsappTemplate: {
        name: process.env.WHATSAPP_TEMPLATE_PHONE_ORDER_PAY!.trim(),
        // The link is the template's button (docs/SMS-DLT-TEMPLATES.md): its address ends in "/pay?t=" and gets the link's secret.
        params: phoneOrderMessageVars({ restaurantName, code: row.code, total: row.total, expiresAt: p.expiresAt, link: row.link }).slice(0, 4),
        buttonSuffix: phoneOrderToken(p.id),
      } });
  return sent.ok;
}

/** All channels together count as one send, and only when a message went out. BUSY: over the limits, or just closed. */
async function sendNow(staff: Staff, p: LoadedPhoneOrder, channels: Channel[]): Promise<'SENT' | 'FAILED' | 'BUSY'> {
  const now = new Date();
  const claimed = await prisma.phoneOrder.updateMany({
    where: {
      id: p.id, orderId: p.orderId, closedReason: null, order: { status: { in: ['PAYMENT_PENDING', 'PAYMENT_FAILED'] } },
      sendCount: { lt: MAX_SENDS }, OR: [{ lastSentAt: null }, { lastSentAt: { lte: new Date(now.getTime() - SEND_GAP_MS) } }],
    },
    data: { sendCount: { increment: 1 }, lastSentAt: now },
  });
  if (!claimed.count) return 'BUSY';
  const sent = await Promise.all(channels.map(async (channel) => {
    const ok = await deliver(p, channel).catch((e) => {
      log.error({ phoneOrderId: p.id, channel, err: (e as Error).name }, 'phone order: message not sent');
      return false;
    });
    await audit('phone_order.send', { actorId: staff.userId, actorRole: staff.role, restaurantId: staff.restaurantId, entityType: 'PhoneOrder', entityId: p.id, after: { channel, automatic: true, ok } });
    return ok;
  }));
  if (!sent.includes(true)) await prisma.phoneOrder.updateMany({ where: { id: p.id, lastSentAt: now }, data: { sendCount: { decrement: 1 }, lastSentAt: p.lastSentAt } });
  await announce(p);
  return sent.includes(true) ? 'SENT' : 'FAILED';
}

/** The order is saved whatever happens here; the row says whether the text went out. */
async function sendOnSave(staff: Staff, id: string): Promise<PhoneOrderRow> {
  try {
    const p = await loadOwn(staff, id);
    const channels: Channel[] = [...((await linkTextAccount(p.restaurantId, p.order.isTest)) ? ['SMS' as const] : []), ...(phoneOrderSenders().whatsapp ? ['WHATSAPP' as const] : [])];
    if (channels.length) await sendNow(staff, p, channels);
  } catch (e) {
    log.error({ phoneOrderId: id, err: (e as Error).name }, 'phone order: saved, but the link was not sent');
  }
  return getRow(staff, id);
}

/** "Send again": Razorpay's text or Flavrly's own SMS, or Flavrly's own WhatsApp account. */
export async function sendPhoneOrder(staff: Staff, id: string, channel: Channel): Promise<PhoneOrderRow> {
  const p = await loadOwn(staff, id);
  assertSendable(p);
  const texts = channel === 'SMS' && !!(await linkTextAccount(p.restaurantId, p.order.isTest));
  if (!texts && !phoneOrderSenders()[channel === 'SMS' ? 'sms' : 'whatsapp']) throw new PhoneOrderError('Automatic sending is not set up. Send the link from your own phone.', 'not_configured');
  const gone = await orderUnavailable(p.orderId);
  if (gone) throw new PhoneOrderError(`${gone} Change the order first.`, 'unavailable');
  // Also notices a page that has ended, so that a new one is made instead of texting a dead one.
  if (texts) await refuseIfMoneyMoving(p.orderId);
  const outcome = await sendNow(staff, p, [channel]);
  if (outcome === 'BUSY') {
    throw p.sendCount >= MAX_SENDS
      ? new PhoneOrderError('The link was already sent 3 times. Call the customer, or send it from your own phone.', 'send_limit', 429)
      : new PhoneOrderError('The link was sent less than a minute ago. Please wait a moment.', 'send_too_soon', 429);
  }
  if (outcome === 'FAILED') throw new PhoneOrderError('The message could not be sent. Send the link from your own phone.', 'send_failed', 502);
  return getRow(staff, id);
}
