/**
 * The orders of the kitchen board and its rules, the same as on the website (apps/web: app/kitchen, lib/order-actions.ts,
 * lib/prep-time.ts, lib/kitchen-settings.ts). Pure: tests/unit/kitchen-app.test.ts of the website compares the two.
 */
import type { Tone } from './tone';

export type TextSize = 'S' | 'M' | 'L' | 'XL';
export type ThemeChoice = 'light' | 'dark' | 'device';
/** The part of the restaurant's "Kitchen and KOT" settings that the board follows. */
export interface ScreenSettings { textSize: TextSize; theme: ThemeChoice; flashNew: boolean; ageColours: boolean; yellowMin: number; redMin: number; showCustomer: boolean }
export const STANDARD: ScreenSettings = { textSize: 'M', theme: 'light', flashNew: false, ageColours: false, yellowMin: 10, redMin: 15, showCustomer: true };
/** Grows the text of a card. */
export const ZOOM: Record<TextSize, number> = { S: 0.85, M: 1, L: 1.2, XL: 1.45 };

export interface Line {
  id: string; name: string; quantity: number; notes: string | null; selectedVariantName: string | null; modifiersSummary: string | null;
  isFreebie: boolean; comboBreakdown: { name: string; qty: number }[] | null;
}
export interface Order {
  id: string; code: string; branchId: string; status: string; fulfillmentType: string | null;
  placedAt: string; acceptedAt: string | null; estimatedReadyAt: string | null; scheduledFor: string | null;
  customerNotes: string | null; pickupCode: string | null; customer: { name: string | null } | null;
  reservation: { table: { name: string } | null } | null; assignment: { status: string } | null;
  suggestedPrepMin?: number; items: Line[];
  _label: { restaurantId: string; restaurantName: string; branchName: string } | null;
}
export interface Snapshot { orders: Order[]; settings: Record<string, { screen: ScreenSettings }> }

// ── Columns ─────────────────────────────────────────────────────────────────
export const COLUMNS = [
  { id: 'new', title: 'New', icon: 'notifications', statuses: ['RECEIVED'] },
  { id: 'cooking', title: 'Preparing', icon: 'flame', statuses: ['ACCEPTED', 'PREPARING'] },
  { id: 'ready', title: 'Ready', icon: 'bag-check', statuses: ['READY'] },
] as const;
export type ColumnId = (typeof COLUMNS)[number]['id'];
export const inColumn = (orders: Order[], id: ColumnId) => { const of: readonly string[] = COLUMNS.find((x) => x.id === id)!.statuses; return orders.filter((o) => of.includes(o.status)); };

export const STATUS: Record<string, string> = {
  RECEIVED: 'New', ACCEPTED: 'Accepted', PREPARING: 'Preparing', READY: 'Ready', RIDER_ASSIGNED: 'A rider is on the way to you', RIDER_REACHED_RESTAURANT: 'The rider is here',
  PICKED_UP: 'Picked up', OUT_FOR_DELIVERY: 'On the way to the customer', RIDER_REACHED_CUSTOMER: 'The rider is at the customer', DELIVERED: 'Finished',
  DELIVERY_OTP_FAILED: 'Delivery problem', CUSTOMER_UNREACHABLE: 'Delivery problem', DELIVERY_FAILED: 'Delivery problem',
  CANCELLED: 'Cancelled', CANCELLED_BY_CUSTOMER: 'Cancelled by the customer', CANCELLED_BY_RESTAURANT: 'Refused or cancelled by the restaurant', CANCELLED_BY_ADMIN: 'Cancelled by Flavrly',
  REFUND_PENDING: 'Cancelled', REFUND_INITIATED: 'Cancelled', REFUNDED: 'Cancelled',
};
export const isCancelled = (status: string) => /^(CANCELLED|REFUND)/.test(status);

// ── Time ────────────────────────────────────────────────────────────────────
export const PREP_MIN = 5, PREP_MAX = 120, PREP_STEP = 5;
/** The next step starts the clock, so this is when the kitchen chooses the minutes. A scheduled order is accepted long before it is cooked. */
export const isBeforeCooking = (o: Pick<Order, 'status' | 'scheduledFor'>) => o.status === (o.scheduledFor ? 'ACCEPTED' : 'RECEIVED');
export const isCooking = (o: Pick<Order, 'status' | 'scheduledFor'>) => o.status === 'PREPARING' || (o.status === 'ACCEPTED' && !o.scheduledFor);
/** Minutes since it was placed, or since it was accepted. */
export const minutesOf = (o: Pick<Order, 'acceptedAt' | 'placedAt'>, now: number) => Math.max(0, Math.floor((now - Date.parse(o.acceptedAt ?? o.placedAt)) / 60_000));
/** How late a card looks. READY orders are waiting for someone else, so they never turn. */
export function orderAge(o: { status: string }, minutes: number, s: Pick<ScreenSettings, 'ageColours' | 'yellowMin' | 'redMin'>): 'ok' | 'yellow' | 'red' {
  if (o.status !== 'RECEIVED' && o.status !== 'ACCEPTED' && o.status !== 'PREPARING') return 'ok';
  if (!s.ageColours) return minutes > (o.status === 'RECEIVED' ? 5 : 25) ? 'red' : 'ok';
  return minutes >= s.redMin ? 'red' : minutes >= s.yellowMin ? 'yellow' : 'ok';
}
export const AGE: Record<'ok' | 'yellow' | 'red', { tone: Tone; icon: 'time-outline' | 'warning' | 'alert-circle' }> = {
  ok: { tone: 'neutral', icon: 'time-outline' }, yellow: { tone: 'warning', icon: 'warning' }, red: { tone: 'danger', icon: 'alert-circle' },
};

// ── What may be done ────────────────────────────────────────────────────────
export const needsRider = (o: Pick<Order, 'fulfillmentType'>) => !o.fulfillmentType || o.fulfillmentType === 'DELIVERY';
/** True while a rider holds the order (offered, accepted or picked up). */
export const hasRider = (o: Pick<Order, 'assignment'>) => ['PENDING', 'ACCEPTED', 'PICKED_UP'].includes(o.assignment?.status ?? '');
/** The hand-over of a READY order without a rider; the others are finished by the rider. */
export function completionLabel(o: Pick<Order, 'status' | 'fulfillmentType' | 'assignment'>): string | null {
  if (o.status !== 'READY') return null;
  if (o.fulfillmentType === 'PICKUP') return 'Mark collected';
  if (o.fulfillmentType === 'DINE_IN') return 'Mark served';
  return needsRider(o) && !hasRider(o) ? 'Delivered by our staff' : null;
}

// ── Words on a card ─────────────────────────────────────────────────────────
/** "Full · Extra cheese, No onion", or null when the line has no options. */
export const optionsOf = (i: Pick<Line, 'selectedVariantName' | 'modifiersSummary'>) => [i.selectedVariantName, i.modifiersSummary].map((p) => p?.trim()).filter(Boolean).join(' · ') || null;
/** A note that speaks of an allergy is red instead of yellow. Customers write freely, so every note stays prominent, also the ones this misses. */
export const isAllergy = (note: string) => /allerg|alerg|anaphyl|intoleran|celiac|coeliac|అలెర్జీ|ఎలర్జీ|అలర్జీ|एलर्जी|ऐलर्जी/i.test(note);
/** What the cook reads on the ticket: when it is not the same any more, the kitchen must look again. */
export const ticketKey = (o: Order) => JSON.stringify([o.customerNotes, o.items.map((i) => [i.name, i.quantity, i.selectedVariantName, i.modifiersSummary, i.notes])]);

/** Sent to Flavrly in English as the reason of the cancellation. */
export const REFUSE_REASONS = ['A dish is sold out', 'Too many orders right now', 'We are closing', 'We cannot deliver this order'] as const;
