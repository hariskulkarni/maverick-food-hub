/**
 * One eligibility check for every path that gives a rider an order — pool
 * claim, batch invitation (offer + accept) and admin assign (P1-9, P1-10,
 * P2-22). Keeps approval, account state, dispatch policy, KYC and the
 * concurrent-order cap in a single place.
 */
import { AssignmentStatus, FulfillmentType, PaymentMethod, type Prisma, type RiderType } from '@prisma/client';
import { prisma } from './db';
import { riderCanClaimOrder, resolveDedicatedGroup, type OrderWithRestaurant } from './rider-sourcing';
import { riderKycGate } from './rider-kyc-gate';
import { getRiderMaxActiveOrders } from './platform-settings';
import { codLimitAllows } from './rider-cod';
import { onBreak } from './rider-preferences';
import { agreementMissing } from '@/lib/rider-consent';

export const ACCEPT_AGREEMENT = 'Accept the rider agreement first. Open flavrly.in/rider, sign in and accept it. In the newest app it is also under Profile, Rider agreement. Then go online again.';

export type IneligibleCode =
  | 'not_found'
  | 'not_approved'
  | 'account_inactive'
  | 'offline'
  | 'offers_paused'
  | 'on_break'
  | 'policy'
  | 'kyc_incomplete'
  | 'agreement_required'
  | 'at_capacity'
  | 'cod_limit';

export type Eligibility = { ok: true } | { ok: false; code: IneligibleCode; message: string; status: number };

export interface EligibilityOpts {
  /** Require isOnline (pool/batch: yes; admin assign: yes). */
  requireOnline?: boolean;
  /**
   * Admin assign: a restaurant admin explicitly picking a fleet rider may skip
   * the DEDICATED_FIRST fallback wait (the mode itself is still enforced).
   */
  ignoreFleetFallbackWindow?: boolean;
  now?: Date;
}

const ACTIVE: AssignmentStatus[] = [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED, AssignmentStatus.PICKED_UP];

export async function activeAssignmentCount(riderId: string): Promise<number> {
  return prisma.riderAssignment.count({ where: { riderId, status: { in: ACTIVE } } });
}

export async function checkRiderEligibility(
  riderId: string,
  order: OrderWithRestaurant & { id?: string; paymentMethod?: PaymentMethod | null; total?: Prisma.Decimal | number; isTest?: boolean },
  opts: EligibilityOpts = {},
): Promise<Eligibility> {
  const rider = await prisma.riderProfile.findUnique({
    where: { id: riderId },
    select: {
      id: true,
      approvedAt: true,
      isOnline: true,
      offersPaused: true,
      agreementVersion: true,
      riderType: true,
      dedicatedRestaurantId: true,
      user: { select: { deletedAt: true, suspendedAt: true, isTestAccount: true } },
      preferences: { select: { breakMode: true, breakUntil: true } },
    },
  });
  if (!rider) return { ok: false, code: 'not_found', status: 404, message: 'Rider not found.' };
  if (rider.user.deletedAt || rider.user.suspendedAt) {
    return { ok: false, code: 'account_inactive', status: 403, message: 'This rider account is not active.' };
  }
  // Location-integrity: offers are paused for a flagged rider ONLY while the
  // auto-pause platform setting is on (service.ts sets offersPaused). This
  // never hard-blocks on its own — an operator clears or resumes from the
  // /platform/rider-integrity review queue.
  if (rider.offersPaused) {
    return {
      ok: false,
      code: 'offers_paused',
      status: 403,
      message: 'New orders are paused for this rider pending a location-integrity review.',
    };
  }
  if (!rider.approvedAt) return { ok: false, code: 'not_approved', status: 403, message: 'Rider not approved.' };
  if (opts.requireOnline && !rider.isOnline) {
    return { ok: false, code: 'offline', status: 400, message: 'Rider must be online.' };
  }
  if (onBreak(rider.preferences, opts.now)) {
    return { ok: false, code: 'on_break', status: 409, message: 'On a break. New orders start again when the break ends.' };
  }

  const group = await resolveDedicatedGroup({
    id: rider.id,
    riderType: rider.riderType as RiderType,
    dedicatedRestaurantId: rider.dedicatedRestaurantId,
    isTestAccount: rider.user.isTestAccount,
  });
  const policyOrder = opts.ignoreFleetFallbackWindow ? { ...order, readyAt: new Date(0) } : order;
  if (!riderCanClaimOrder(group, policyOrder, opts.now ?? new Date())) {
    return order.fulfillmentType === FulfillmentType.DELIVERY
      ? { ok: false, code: 'policy', status: 403, message: 'This order is not available to this rider.' }
      : { ok: false, code: 'policy', status: 409, message: 'This is not a delivery order, so it does not need a rider.' };
  }

  if (agreementMissing(rider.agreementVersion)) {
    return { ok: false, code: 'agreement_required', status: 409, message: ACCEPT_AGREEMENT };
  }

  const kyc = await riderKycGate(rider.id, opts.now);
  if (!kyc.canGoOnline) {
    return { ok: false, code: 'kyc_incomplete', status: 403, message: kyc.message ?? 'KYC incomplete.' };
  }

  const [cap, active] = await Promise.all([getRiderMaxActiveOrders(), activeAssignmentCount(rider.id)]);
  if (active >= cap) {
    return {
      ok: false,
      code: 'at_capacity',
      status: 409,
      message: `You already have ${active} active ${active === 1 ? 'delivery' : 'deliveries'} (limit ${cap}). Finish one first.`,
    };
  }

  // A dedicated rider hands the cash to the restaurant, so Flavrly never
  // reconciles it and a limit here would block them for good. Cash of a test order is not real.
  if (order.paymentMethod === PaymentMethod.COD && rider.riderType !== 'DEDICATED' && !order.isTest) {
    const cod = await codLimitAllows(prisma, rider.id, Number(order.total ?? 0), order.id);
    if (!cod.ok) {
      return {
        ok: false,
        code: 'cod_limit',
        status: 409,
        message: `Cash limit reached: ₹${cod.outstanding} of cash orders already held (limit ₹${cod.limit}). Deposit the cash first, or take a prepaid order.`,
      };
    }
  }
  return { ok: true };
}
