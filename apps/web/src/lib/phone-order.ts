/**
 * Phone orders: staff take the order on a call and the caller pays by link. Shared by the server and the screens;
 * nothing here touches the database.
 */
import { brand } from './brand';
import { formatIst } from './ist';

/** Minutes the payment link stays open. 120 is for scheduled orders only. */
export const EXPIRY_CHOICES = [10, 20, 30, 60] as const;
export const SCHEDULED_EXPIRY_MIN = 120;
export const DEFAULT_EXPIRY_MIN = 20;
/** Money that arrives this long after the link ended may still become an order. */
export const LATE_MONEY_MS = 15 * 60_000;
export const MAX_SENDS = 3;
export const SEND_GAP_MS = 60_000;

export type PhoneOrderStage = 'NOT_SENT' | 'SENT' | 'OPENED' | 'PAYING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'NOT_MINE';
export type PhoneOrderChannel = 'WHATSAPP' | 'SMS' | 'COPY';
export type MoneyBackState = 'REFUNDING' | 'REFUND_SENT' | 'NOT_REFUNDED';

export type PhoneOrderLine =
  | { menuItemId: string; variantId?: string | null; optionIds?: string[]; quantity: number; notes?: string }
  | { comboId: string; quantity: number; notes?: string };

/** A new address. The pin is needed to work out the delivery area and fee. */
export interface PhoneOrderAddress {
  line1: string;
  line2?: string;
  landmark?: string;
  floor?: string;
  instructions?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  label?: string;
  lat: number;
  lng: number;
}

/** Body of POST /api/admin/phone-orders and PUT /api/admin/phone-orders/[id]. */
export interface PhoneOrderInput {
  phone: string;
  callerName: string;
  branchId: string;
  fulfillmentType: 'PICKUP' | 'DELIVERY';
  address?: PhoneOrderAddress;
  addressId?: string;
  lines: PhoneOrderLine[];
  notes?: string;
  scheduledFor?: string | null;
  couponCode?: string;
  /** 8 to 64 letters, digits, "-" or "_". The same id and body never make a second order. */
  clientRequestId: string;
  expiresInMin?: number;
  /** Create only: save although this number has an unpaid order at this branch (409 `open_order_exists`). */
  allowSecond?: boolean;
}

/** Body of POST /quote. `lines` may be empty, to check the delivery area first. `phone` and `phoneOrderId` (when editing) make the price exactly what creating would charge. */
export interface PhoneOrderQuoteInput extends Pick<PhoneOrderInput, 'branchId' | 'fulfillmentType' | 'address' | 'addressId' | 'lines' | 'couponCode' | 'scheduledFor'> {
  phone?: string;
  phoneOrderId?: string;
}

export interface PhoneOrderQuote {
  subtotal: number;
  discount: number;
  delivery: number;
  packing: number;
  tax: number;
  total: number;
  /** Rupees still missing to reach the area's minimum order; 0 when reached. */
  minOrderShort: number;
  /** The free dish this order earns. */
  gift: string | null;
  /** null for pickup, or while there is no address yet. */
  serviceable: boolean | null;
  distanceKm: number | null;
  etaMin: number | null;
  /** Plain sentences. The order cannot be placed while there is one. */
  problems: string[];
}

export interface PhoneOrderSavedAddress { id: string; label: string; line: string; lat: number | null; lng: number | null }

/** A line of an earlier order. Ids are null when the dish cannot be added as it was (`available` is false). */
export interface PhoneOrderPastLine {
  menuItemId: string | null;
  comboId: string | null;
  variantId: string | null;
  optionIds: string[];
  /** Size and add-ons in words, for the screen. */
  options: string | null;
  quantity: number;
  notes: string | null;
  name: string;
  /** Today's price of one; 0 when not available. */
  unitPrice: number;
  available: boolean;
}

export interface PhoneOrderCaller {
  known: boolean;
  name: string | null;
  addresses: PhoneOrderSavedAddress[];
  recentOrders: { id: string; code: string; placedAt: string; total: number; items: PhoneOrderPastLine[] }[];
  openPhoneOrder: PhoneOrderRow | null;
}

export interface PhoneOrderRow {
  id: string;
  orderId: string;
  code: string;
  branchId: string;
  phone: string;
  callerName: string;
  total: number;
  itemsSummary: string;
  fulfillmentType: string;
  scheduledFor: string | null;
  stage: PhoneOrderStage;
  /** Order.status; useful once the stage is PAID. */
  orderStatus: string;
  expiresAt: string;
  sendCount: number;
  lastSentAt: string | null;
  openedAt: string | null;
  paidAt: string | null;
  link: string;
  message: string;
  whatsappUrl: string;
  smsUrl: string;
  canAutoSend: { sms: boolean; whatsapp: boolean };
  /** The text Razorpay sends with its own payment page. ENDED: that page no longer works. null: none was tried. */
  text: 'SENT' | 'FAILED' | 'ENDED' | null;
  /** Who took the call: the restaurant's own admin, or one of Flavrly's admin assistants. */
  takenBy: { name: string; role: 'ADMIN' | 'ADMIN_ASSIST' };
  canEdit: boolean;
  canCancel: boolean;
  /** Why the caller cannot pay now, or what happened to their money. */
  problem: string | null;
  /** Set when money came in that did not pay for this order. */
  refund: MoneyBackState | null;
}

/** GET /api/admin/phone-orders/[id]: the row and what the form needs to change it. */
export interface PhoneOrderDetail {
  phoneOrder: PhoneOrderRow;
  draft: {
    branchId: string;
    fulfillmentType: 'PICKUP' | 'DELIVERY';
    addressId: string | null;
    address: PhoneOrderSavedAddress | null;
    lines: PhoneOrderPastLine[];
    notes: string | null;
    scheduledFor: string | null;
    couponCode: string | null;
  };
}

export type PayState = 'OPEN' | 'PAYING' | 'PAID' | 'EXPIRED' | 'CANCELLED' | 'CHANGED' | 'NOT_MINE' | 'UNAVAILABLE';

/** Answer of POST /api/pay/view. */
export interface PayView {
  state: PayState;
  /** What to tell the customer when the state is not OPEN, PAYING or PAID. */
  message: string | null;
  restaurant: { name: string; logoUrl: string | null; phone: string | null };
  code: string;
  firstName: string;
  items: { name: string; quantity: number; options: string | null; total: number }[];
  charges: { label: string; amount: number }[];
  total: number;
  fulfillmentType: string;
  /** Locality only, never the address. */
  area: string | null;
  scheduledFor: string | null;
  expiresAt: string;
  methods: string[];
  tracking: { status: string; label: string; readyAt: string | null; etaMin: number | null } | null;
  pickupCode: string | null;
  /** What the customer tells the rider at the door. */
  deliveryCode: string | null;
  refund: MoneyBackState | null;
}

const PAYABLE = ['PAYMENT_PENDING', 'PAYMENT_FAILED'];

export function phoneOrderStage(
  o: {
    closedReason: 'EXPIRED' | 'CANCELLED' | 'NOT_MINE' | null;
    orderStatus: string;
    /** The order reached the kitchen. */
    paidAt: Date | null;
    /** Money is with the bank, or a payment window was opened a moment ago. */
    paying: boolean;
    openedAt: Date | null;
    sendCount: number;
    expiresAt: Date;
    /** Closed to be replaced by a changed order that is not saved yet. */
    changing?: boolean;
  },
  now = new Date(),
): PhoneOrderStage {
  if (o.closedReason) return o.closedReason;
  if (o.paidAt) return 'PAID';
  if (!PAYABLE.includes(o.orderStatus) && !o.changing) return 'CANCELLED';
  if (o.paying) return 'PAYING';
  if (o.expiresAt <= now) return 'EXPIRED';
  if (o.openedAt) return 'OPENED';
  return o.sendCount > 0 ? 'SENT' : 'NOT_SENT';
}

export const payLink = (token: string) => `${brand.url}/pay?t=${token}`;

/** "450" or "450.50": SMS has no room for more. */
const rupees = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
/** "7:45 pm" in India, with a plain space: any other space would turn the text into a costlier SMS. */
export const payByTime = (d: Date) => formatIst(d, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');

/** The variable parts of the message, in the order of the registered SMS and WhatsApp templates. */
export const phoneOrderMessageVars = (o: { restaurantName: string; code: string; total: number; expiresAt: Date; link: string }) => [
  o.restaurantName, o.code, rupees(o.total), payByTime(o.expiresAt), o.link,
];

/** The text registered in server/notifications/sms-templates.ts. No full stop after the link: some phones make it part of the address. */
export function phoneOrderMessage(o: Parameters<typeof phoneOrderMessageVars>[0]): string {
  const [name, code, total, by, link] = phoneOrderMessageVars(o);
  return `${name}: your order ${code} is ready to pay, Rs ${total}. Pay by ${by}: ${link} We never ask for your PIN or OTP.`;
}

/** `phone` is +91 and ten digits. */
export const whatsappUrl = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
export const smsUrl = (phone: string, text: string) => `sms:${phone}?body=${encodeURIComponent(text)}`;

/**
 * The customer's name as staff may see it. For a phone order it is what the caller said: the number may belong to an
 * account this restaurant has never served.
 */
export function staffCustomerName(o: { source?: string; phoneOrder?: { callerName: string } | null; customer?: { name: string | null } | null }): string | null {
  return o.source === 'PHONE' ? o.phoneOrder?.callerName ?? null : o.customer?.name ?? null;
}
