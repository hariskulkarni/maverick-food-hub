/**
 * An order on staff screens: its type and the rules of the website's boards (lib/order-actions, lib/checkout-helpers,
 * lib/prep-time there; tests/unit/admin-app-orders.test.ts compares the two). Pure: no React, no native code.
 */
import { clock, day, money } from './format';

type Amount = number | string;
export interface OrderItem {
  id: string; name: string; quantity: number; unitPrice: Amount; isFreebie?: boolean;
  selectedVariantName?: string | null; modifiersSummary?: string | null; notes?: string | null;
}
/** A row of the order boards. What only the order's own page has is optional. */
export interface Order {
  id: string; code: string; branchId: string; status: string; placedAt: string;
  fulfillmentType?: string | null; source?: string | null; paymentMethod?: string | null;
  payments?: { status: string; method: string }[];
  scheduledFor?: string | null; estimatedReadyAt?: string | null; suggestedPrepMin?: number;
  pickupCode?: string | null; cancelReason?: string | null; customerNotes?: string | null;
  subtotal: Amount; total: Amount; taxAmount?: Amount; deliveryFee?: Amount; packagingFee?: Amount; discountAmount?: Amount;
  walletApplied?: Amount; loyaltyApplied?: Amount; signupBonusApplied?: Amount; reservationDepositApplied?: Amount;
  items: OrderItem[];
  customer: { name: string | null; phone: string | null };
  address?: { line1: string; city: string; postalCode?: string | null } | null;
  assignment?: { status: string; rider?: { id: string; vehicleNumber?: string | null; user: { name: string | null } } | null } | null;
  _label?: { restaurantId: string; restaurantName: string; branchName: string } | null;
  tableName?: string | null;
  statusEvents?: { status: string; createdAt: string }[];
  feedback?: { foodRating: number | null; overallRating: number | null; issueTags: string[]; comment: string | null; imageUrl: string | null } | null;
}

// ── Words ───────────────────────────────────────────────────────────────────
export const STATUS_LABELS: Record<string, string> = {
  PAYMENT_PENDING: 'Awaiting Payment', PAYMENT_FAILED: 'Payment Failed', RECEIVED: 'Order Received', ACCEPTED: 'Accepted',
  PREPARING: 'Preparing', READY: 'Ready for Pickup', RIDER_ASSIGNED: 'Rider Assigned', RIDER_REACHED_RESTAURANT: 'Rider at Restaurant',
  PICKED_UP: 'Picked Up', OUT_FOR_DELIVERY: 'Out for Delivery', RIDER_REACHED_CUSTOMER: 'Rider at Your Door',
  DELIVERY_OTP_FAILED: 'Delivery Code Failed', CUSTOMER_UNREACHABLE: 'Customer Unreachable', DELIVERY_FAILED: 'Delivery Failed',
  DELIVERED: 'Delivered', CANCELLED: 'Cancelled', CANCELLED_BY_CUSTOMER: 'Cancelled by Customer',
  CANCELLED_BY_RESTAURANT: 'Cancelled by Restaurant', CANCELLED_BY_ADMIN: 'Cancelled by Support',
  REFUND_PENDING: 'Refund Under Review', REFUND_INITIATED: 'Refund Initiated', REFUNDED: 'Refunded',
};
export const statusLabel = (status: string, type?: string | null) =>
  status === 'DELIVERED' && type === 'PICKUP' ? 'Collected'
  : status === 'DELIVERED' && type === 'DINE_IN' ? 'Served'
  : status === 'READY' && type === 'DINE_IN' ? 'Ready'
  : status === 'READY' && type === 'DELIVERY' ? 'Food ready'
  : STATUS_LABELS[status] ?? status;
export const TYPE_LABEL: Record<string, string> = { DELIVERY: 'Delivery', PICKUP: 'Pickup', DINE_IN: 'Dine-in' };
export const isTestOrder = (o: { code: string }) => o.code.startsWith('TEST-');
export const itemOptions = (i: OrderItem) => [i.selectedVariantName, i.modifiersSummary].map((p) => p?.trim()).filter(Boolean).join(' · ');
/** An amount to the paisa when it has one: it has to match what was charged. */
export const exact = (v: Amount) => (Number(v) % 1 ? `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : money(v));
export const slotText = (iso: string, now = Date.now()) => `Scheduled for ${day(iso) === day(new Date(now)) ? '' : `${day(iso)}, `}${clock(iso)}`;

// ── Money ───────────────────────────────────────────────────────────────────
export type PaymentState = 'PAID' | 'CONFIRMING' | 'UNCONFIRMED' | 'UNPAID' | 'REFUNDED' | 'CASH' | 'WALLET';
export const PAYMENT_LABEL: Record<PaymentState, string> = {
  PAID: 'Paid online', CONFIRMING: 'Not confirmed yet', UNCONFIRMED: 'Not paid', UNPAID: 'Not paid', REFUNDED: 'Refunded', CASH: 'Cash', WALLET: 'Wallet and rewards',
};
type Paid = Pick<Order, 'status' | 'paymentMethod' | 'payments'>;
const isOnline = (method?: string | null) => method === 'RAZORPAY' || method === 'PHONEPE';
const payable = (status: string) => status === 'PAYMENT_PENDING' || status === 'PAYMENT_FAILED';
export function paymentState(o: Paid): PaymentState {
  if (o.status === 'REFUNDED') return 'REFUNDED';
  const online = (o.payments ?? []).filter((p) => isOnline(p.method));
  const has = (s: string) => online.some((p) => p.status === s);
  if (has('CAPTURED')) return 'PAID';
  if (has('REFUNDED')) return o.paymentMethod === 'COD' && o.status === 'DELIVERED' ? 'CASH' : 'REFUNDED';
  if (o.paymentMethod === 'COD') return 'CASH';
  if (o.paymentMethod === 'WALLET') return 'WALLET';
  if (has('AUTHORIZED')) return 'CONFIRMING';
  return payable(o.status) && isOnline(o.paymentMethod) && has('PENDING') ? 'UNCONFIRMED' : 'UNPAID';
}
/** No ticket, no bill and no cooking for such an order. */
export const moneyNeverArrived = (o: Paid) =>
  payable(o.status) || (o.status.startsWith('CANCELLED') && ['UNPAID', 'UNCONFIRMED', 'CONFIRMING'].includes(paymentState(o)));

// ── Steps ───────────────────────────────────────────────────────────────────
type Leg = Pick<Order, 'status' | 'fulfillmentType' | 'assignment'>;
export const needsRider = (o: Pick<Order, 'fulfillmentType'>) => !o.fulfillmentType || o.fulfillmentType === 'DELIVERY';
export const hasRider = (o: Pick<Order, 'assignment'>) => ['PENDING', 'ACCEPTED', 'PICKED_UP'].includes(o.assignment?.status ?? '');
export const OWN_DELIVERY_CONFIRM = 'Has your own staff handed this order to the customer? It will be marked delivered and taken off the riders’ list.';

export type Step = { to: 'ACCEPTED' | 'PREPARING' | 'FOOD_READY' | 'DELIVERED'; label: string };
/** The one next step of the restaurant; null when it waits for somebody else or is over. */
export function nextStep(o: Leg): Step | null {
  switch (o.status) {
    case 'RECEIVED': return { to: 'ACCEPTED', label: 'Accept' };
    case 'ACCEPTED': return { to: 'PREPARING', label: 'Start preparing' };
    case 'PREPARING': return { to: 'FOOD_READY', label: needsRider(o) ? 'Food ready — call rider' : 'Food ready' };
    case 'READY':
      if (o.fulfillmentType === 'PICKUP') return { to: 'DELIVERED', label: 'Mark collected' };
      if (o.fulfillmentType === 'DINE_IN') return { to: 'DELIVERED', label: 'Mark served — complete' };
      return hasRider(o) ? null : { to: 'DELIVERED', label: 'Delivered by our staff' };
    default: return null;
  }
}
export const canReject = (o: Leg) => o.status === 'RECEIVED';
export const canCancel = (o: Leg) => ['ACCEPTED', 'PREPARING'].includes(o.status) || (o.status === 'READY' && !hasRider(o));
export const freeGift = (o: Pick<Order, 'items'>) => o.items.find((i) => i.isFreebie);
export const canRemoveGift = (o: Order) => ['RECEIVED', 'ACCEPTED'].includes(o.status) && !!freeGift(o);
/** Only while no rider has it. As on the website, changing the rider is for the super admin, on the live map. */
export const canChooseRider = (o: Leg) => needsRider(o) && ['ACCEPTED', 'PREPARING', 'READY'].includes(o.status) && !hasRider(o);
export const CANCEL_REASONS = ['The restaurant is too busy', 'An item is sold out', 'Equipment problem in the kitchen', 'The restaurant is closing early', 'The customer asked to cancel'];
/** What happens to the money, said before a cancellation. */
export function refundText(o: Paid & Pick<Order, 'total'>): string {
  const s = paymentState(o);
  return s === 'PAID' ? `The customer paid ${exact(o.total)} online and is refunded.`
    : s === 'CASH' ? 'This is a cash order, so no online payment is refunded.'
    : 'If the customer has paid, they are refunded.';
}

// ── Time ────────────────────────────────────────────────────────────────────
type Cooking = Pick<Order, 'status' | 'scheduledFor' | 'estimatedReadyAt'>;
export const PREP_CHOICES = Array.from({ length: 24 }, (_, i) => (i + 1) * 5);
/** The next step starts the clock, so this is when the kitchen chooses the minutes. */
export const isBeforeCooking = (o: Cooking) => o.status === (o.scheduledFor ? 'ACCEPTED' : 'RECEIVED');
export const isCooking = (o: Cooking) => o.status === 'PREPARING' || (o.status === 'ACCEPTED' && !o.scheduledFor);
export const isLate = (o: Cooking, now: number) => isCooking(o) && !!o.estimatedReadyAt && new Date(o.estimatedReadyAt).getTime() <= now;
/** Time since a moment as a timer: 4:09, or 1:04:09 above an hour. */
export function timerText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}`;
}

// ── Board ───────────────────────────────────────────────────────────────────
const ON_THE_WAY = ['OUT_FOR_DELIVERY', 'PICKED_UP', 'RIDER_REACHED_CUSTOMER', 'DELIVERY_OTP_FAILED', 'CUSTOMER_UNREACHABLE'];
const ACTIVE = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'RIDER_ASSIGNED', 'RIDER_REACHED_RESTAURANT', ...ON_THE_WAY];
const CANCELLED = ['CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT', 'CANCELLED_BY_ADMIN'];
export const GROUPS = [
  { id: 'ACTIVE', label: 'Active', match: (o: Order) => ACTIVE.includes(o.status) },
  { id: 'PENDING', label: 'Pending', match: (o: Order) => o.status === 'RECEIVED' },
  { id: 'PREPARING', label: 'Preparing', match: (o: Order) => ['ACCEPTED', 'PREPARING', 'READY'].includes(o.status) },
  { id: 'OUT', label: 'Out for delivery', match: (o: Order) => ON_THE_WAY.includes(o.status) },
  { id: 'COMPLETED', label: 'Completed', match: (o: Order) => o.status === 'DELIVERED' },
  { id: 'CANCELLED', label: 'Cancelled', match: (o: Order) => CANCELLED.includes(o.status) },
  { id: 'ALL', label: 'All', match: () => true },
] as const;
export type GroupId = (typeof GROUPS)[number]['id'];
export const PAYMENTS = [
  { id: 'ALL', label: 'All', match: () => true },
  { id: 'COD', label: 'COD', match: (o: Order) => o.paymentMethod === 'COD' },
  { id: 'ONLINE', label: 'Online paid', match: (o: Order) => paymentState(o) === 'PAID' },
  { id: 'UNPAID', label: 'Payment not received', match: moneyNeverArrived },
] as const;
export interface Filters { branch: string; type: string; payment: (typeof PAYMENTS)[number]['id'] }
export const NO_FILTERS: Filters = { branch: 'ALL', type: 'ALL', payment: 'ALL' };

/** Orders that fit the filters and the search, before the group is applied (so each group can show its count). */
export function search(orders: Order[], f: Filters, text: string): Order[] {
  const q = text.trim().toLowerCase();
  const pays = PAYMENTS.find((p) => p.id === f.payment)!.match as (o: Order) => boolean;
  return orders.filter((o) =>
    (f.branch === 'ALL' || o.branchId === f.branch) && (f.type === 'ALL' || (o.fulfillmentType ?? 'DELIVERY') === f.type) && pays(o)
    && (!q || [o.code, o.customer.name, o.customer.phone, ...o.items.map((i) => i.name)].some((s) => s?.toLowerCase().includes(q))));
}
/** New orders first, the longest waiting on top; then the newest. */
export const sortBoard = (orders: Order[]) =>
  [...orders].sort((a, b) => {
    const [x, y] = [a.status === 'RECEIVED', b.status === 'RECEIVED'];
    const byAge = Date.parse(a.placedAt) - Date.parse(b.placedAt);
    return x !== y ? (x ? -1 : 1) : x ? byAge : -byAge;
  });

// ── Branches ────────────────────────────────────────────────────────────────
export interface BranchNow {
  id: string; name: string; state: 'open' | 'paused' | 'closed' | 'off'; label: string;
  paused: boolean; reason: string | null; until: string | null; customerSees: string | null;
}
export const PAUSE_REASONS = ['Too busy', 'Out of stock', 'Equipment issue', 'Closing early', 'Other'];
export const PAUSE_TIMES: { minutes: 15 | 30 | 60 | null; label: string }[] = [
  { minutes: 15, label: '15 minutes' }, { minutes: 30, label: '30 minutes' }, { minutes: 60, label: '1 hour' }, { minutes: null, label: 'Until I resume' },
];
/** What customers will read, as the server words it (pausedMessage). */
export function pausedText(minutes: number | null, now = Date.now()): string {
  if (minutes === null) return 'This restaurant has paused orders for now. Please check back later.';
  const until = new Date(now + minutes * 60_000);
  return `This restaurant has paused orders. Back at ${day(until) === day(new Date(now)) ? clock(until) : `${day(until)}, ${clock(until)}`}.`;
}
