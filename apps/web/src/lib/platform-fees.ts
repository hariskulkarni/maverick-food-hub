/**
 * The one source of Flavrly's commission and fee rates, and of the commission formula.
 * Used by the settlement, every report and the public partner terms. No server-only imports.
 * Tax rates are defaults, not tax advice: a super admin edits them on /platform/settlements.
 */
import { clampTwo } from './utils';

/** Commission for a new restaurant, in percent (same as the default of Restaurant.commissionPct). */
export const DEFAULT_COMMISSION_PCT = 15;
/** The highest commission a form or the service accepts, in percent. */
export const MAX_COMMISSION_PCT = 50;
/** The highest bonus for a rider referral, in rupees. */
export const REFERRAL_BONUS_MAX = 10_000;
/** Online payment fee when Flavrly's gateway account collects, in percent (default of Restaurant.paymentFeePct). */
export const DEFAULT_PAYMENT_FEE_PCT = 2;
/** GST on Flavrly's own commission and payment fee, in percent. */
export const GST_ON_FEE_PCT = 18;
/** GST TCS (section 52). 0: not collected on restaurant services taxed under section 9(5). */
export const DEFAULT_TCS_PCT = 0;
/** Income-tax TDS on e-commerce sales (formerly section 194-O). */
export const DEFAULT_TDS_PCT = 0.1;

export interface SettlementTaxes {
  tcsPct: number;
  tdsPct: number;
}

/** Commission is charged on food after the discounts the restaurant itself pays for, never on GST, packing or delivery. */
export function commissionBase(subtotal: number, restaurantDiscount: number): number {
  return clampTwo(Math.max(0, subtotal - restaurantDiscount));
}

export function commissionOn(base: number, commissionPct: number): number {
  return clampTwo((base * commissionPct) / 100);
}
