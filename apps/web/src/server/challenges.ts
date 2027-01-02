/**
 * Challenge engine — gamified offers that encourage repeat orders.
 *
 * The public surface comes in two flavours:
 *
 *   PURE (tested without a DB):
 *     applyOrderToProgress(challenge, prev, order)
 *       → advances a customer's progress for a single delivered order.
 *         Returns `{ next, completed, justCompleted }`. Deterministic;
 *         all state lives in `prev` and `order` so the same call replays.
 *
 *     percentComplete(challenge, value)
 *       → 0..100 progress percentage for the UI bar.
 *
 *     orderIsEligible(order, challenge)
 *       → true if the order satisfies challenge.minOrderValue + windowing.
 *
 *   DB-AWARE (called by the order-delivered hook + UI endpoints):
 *     refreshChallengeProgressForOrder(orderId)
 *       → idempotent. Loads the delivered order, finds every active
 *         challenge that could apply, advances each progress row in a
 *         transaction, and emits a ChallengeReward + Offer if any
 *         completes.
 *
 *     listChallengesForCustomer(userId)
 *       → returns active challenges + the customer's progress for each,
 *         with `value`, `target`, `percent`, `completed`, and `reward`
 *         hydrated. Powers the /rewards page.
 *
 *     listRewardsForCustomer(userId)
 *       → returns issued ChallengeRewards including the linked Offer,
 *         so the UI can show coupon code + expiry.
 *
 * Fraud prevention rules enforced here (in addition to the hook only
 * firing on DELIVERED):
 *   - `challenge.phoneVerifiedOnly` → reject when user.phone is null/blank.
 *   - `challenge.perCustomerLimit` → don't issue a 2nd reward for the same
 *     (challenge, user) in one period. Enforced in the issuance transaction.
 *   - `challenge.totalLimit` → don't issue beyond the global cap.
 *   - Per-phone reuse check: if any ChallengeReward already exists for the
 *     same challengeId AND phoneSnapshot, refuse — protects against multi-
 *     account abuse with one phone number.
 *   - Cancelled/refunded/payment-failed orders never reach this module —
 *     the hook only fires on the DELIVERED transition.
 */
import { jsonError } from './http/validate';
import { addDaysToKey, istDayKey, istParts } from '@/lib/ist';
import type { ChallengeType, ChallengeWindow, ChallengeRewardType, Prisma } from '@prisma/client';
import { prisma } from './db';
import { lockCustomer, orderedPhoneHash } from './offers';
import { audit } from './audit';
import { clampTwo } from '@/lib/utils';

// ── Public types ─────────────────────────────────────────────────────────

/** 400 when a reward gives nothing, or more than the whole price; null when it is fine. */
export function badReward(type: string, value: number): Response | null {
  if (type === 'FREE_DELIVERY') return null; // has no amount
  if (!(value > 0)) return jsonError('The reward must be more than 0.');
  return type === 'PERCENT_OFF' && value > 100 ? jsonError('The reward cannot be more than 100%.') : null;
}

export interface ChallengeLite {
  id: string;
  name: string;
  description: string | null;
  type: ChallengeType;
  target: number;
  window: ChallengeWindow;
  minOrderValue: number | string | null;
  rewardType: ChallengeRewardType;
  rewardValue: number | string;
  rewardMaxDiscount: number | string | null;
  rewardValidityDays: number;
  validFrom: Date | string;
  validTo: Date | string | null;
  isActive: boolean;
  priority: number;
  perCustomerLimit: number;
  phoneVerifiedOnly: boolean;
  totalLimit: number | null;
  totalIssued: number;
  brandId: string | null;
  restaurantId: string | null;
}

export interface OrderForProgress {
  id: string;
  customerId: string;
  total: number;
  placedAt: Date;
  // Optional context — we look these up from branch.restaurantId in the hook.
  restaurantId?: string | null;
  brandId?: string | null;
}

export interface ProgressState {
  /** Numeric counter — meaning depends on Challenge.type. */
  value: number;
  /** Free-form per-type state (cuisine ID set, last weekend ISO, …). */
  metadata: ProgressMetadata;
  completed: boolean;
}

export interface ProgressMetadata {
  cuisineIds?: string[];               // for CUISINE_VARIETY
  lastWeekendISO?: string | null;       // for WEEKEND_STREAK (Sunday of last counted weekend)
  orderIds?: string[];                  // for FIRST_N_ORDERS (cap idempotency)
  period?: string;                      // the month or week this progress belongs to (see periodKey)
}

// ── Helpers ──────────────────────────────────────────────────────────────

function num(v: any, fallback = 0): number {
  if (v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Return the Sunday-of-week ISO string for any date. Used by WEEKEND_STREAK
 *  to canonicalise "the customer ordered on Saturday or Sunday of this week". */
function sundayISO(d: Date): string {
  // India week: Sunday stays, Mon..Sat move forward to the coming Sunday.
  return addDaysToKey(istDayKey(d), (7 - istParts(d).dayOfWeek) % 7);
}

/** Is the given date on Sat or Sun? */
function isWeekend(d: Date): boolean {
  const day = istParts(d).dayOfWeek;
  return day === 0 || day === 6;
}

/** Calendar-month identifier "YYYY-MM" used to scope MONTHLY windows. */
function monthKey(d: Date): string {
  return istDayKey(d).slice(0, 7);
}
function weekKey(d: Date): string {
  // ISO week-ish: use sundayISO as a stable string sort key.
  return sundayISO(d);
}

/**
 * The month or week whose progress `at` counts toward, null when the challenge does not repeat.
 * A weekend streak runs over several weeks, so a weekly window cannot restart it.
 */
export function periodKey(challenge: Pick<ChallengeLite, 'window' | 'type'>, at: Date): string | null {
  if (challenge.window === 'MONTHLY') return monthKey(at);
  if (challenge.window === 'WEEKLY' && challenge.type !== 'WEEKEND_STREAK') return weekKey(at);
  return null;
}

/** When the current month or week began (midnight in India): rewards are limited per period. Null: for ever. */
function periodStart(challenge: Pick<ChallengeLite, 'window' | 'type'>, at: Date): Date | null {
  const key = periodKey(challenge, at);
  if (!key) return null;
  return new Date(`${challenge.window === 'MONTHLY' ? `${key}-01` : addDaysToKey(key, -6)}T00:00:00+05:30`);
}

/** The stored progress as it stands at `at`: a new month or week starts from zero. */
function progressAt(
  challenge: Pick<ChallengeLite, 'window' | 'type'>,
  row: { value: unknown; metadata: unknown; completed: boolean; updatedAt: Date } | null | undefined,
  at: Date
): ProgressState {
  const period = periodKey(challenge, at);
  const empty: ProgressState = { value: 0, metadata: period ? { period } : {}, completed: false };
  if (!row) return empty;
  const metadata = (row.metadata as ProgressMetadata | null) ?? {};
  // Rows written before the period was stored: the day of their last change tells it.
  if (period && (metadata.period ?? periodKey(challenge, row.updatedAt)) !== period) return empty;
  return { value: Number(row.value), metadata: period ? { ...metadata, period } : metadata, completed: row.completed };
}

// ── Window gating ────────────────────────────────────────────────────────

/**
 * Does `order.placedAt` fall inside the challenge's active window?
 *
 *   LIFETIME → always true (within validFrom/validTo)
 *   MONTHLY  → same calendar month as `referenceNow`
 *   WEEKLY   → same Sunday-of-week as `referenceNow`
 *   CUSTOM   → bounded by validFrom..validTo (already checked on the SQL side)
 */
export function orderIsInChallengeWindow(challenge: ChallengeLite, order: OrderForProgress, referenceNow: Date = new Date()): boolean {
  const placed = new Date(order.placedAt);
  const from = new Date(challenge.validFrom);
  if (placed < from) return false;
  if (challenge.validTo && placed > new Date(challenge.validTo)) return false;
  switch (challenge.window) {
    case 'LIFETIME': return true;
    case 'MONTHLY':  return monthKey(placed) === monthKey(referenceNow);
    case 'WEEKLY':   return weekKey(placed)  === weekKey(referenceNow);
    case 'CUSTOM':   return true; // validFrom/validTo bound the whole challenge
    default:         return true;
  }
}

/**
 * Min-order-value gate. Returns true when the order's total meets the floor
 * (or the challenge has no minimum).
 */
export function orderMeetsMinimum(challenge: ChallengeLite, order: OrderForProgress): boolean {
  const min = num(challenge.minOrderValue, 0);
  return min <= 0 || order.total >= min;
}

/** Combined gate used by `applyOrderToProgress` and the hook. */
export function orderIsEligible(challenge: ChallengeLite, order: OrderForProgress, referenceNow: Date = new Date()): boolean {
  return orderIsInChallengeWindow(challenge, order, referenceNow) && orderMeetsMinimum(challenge, order);
}

// ── Pure progress machine ────────────────────────────────────────────────

/**
 * Apply ONE delivered order to a customer's progress for ONE challenge.
 * Returns `next` with the updated state, plus `justCompleted` so the caller
 * can fire the reward emission only once.
 *
 * Idempotent: if the order is already recorded in the metadata's order list
 * (FIRST_N_ORDERS / CUISINE_VARIETY de-dupe), this is a no-op.
 */
export function applyOrderToProgress(
  challenge: ChallengeLite,
  prev: ProgressState,
  order: OrderForProgress,
  referenceNow: Date = new Date()
): { next: ProgressState; justCompleted: boolean } {
  // Already completed challenges are sticky — never decrement, never re-fire.
  if (prev.completed) return { next: prev, justCompleted: false };
  if (!orderIsEligible(challenge, order, referenceNow)) return { next: prev, justCompleted: false };

  const meta: ProgressMetadata = { ...(prev.metadata ?? {}) };
  // Avoid double-counting if the same order is replayed
  const seenOrders = new Set(meta.orderIds ?? []);
  if (seenOrders.has(order.id)) return { next: prev, justCompleted: false };

  let value = prev.value;
  switch (challenge.type) {
    case 'ORDER_COUNT':
    case 'FIRST_N_ORDERS': {
      value = prev.value + 1;
      const orderIds = (meta.orderIds ?? []).concat(order.id);
      meta.orderIds = orderIds.slice(-challenge.target); // cap memory at target
      break;
    }
    case 'SPEND_THRESHOLD': {
      value = clampTwo(prev.value + order.total);
      const orderIds = (meta.orderIds ?? []).concat(order.id);
      meta.orderIds = orderIds.slice(-100); // keep last 100 for traceability
      break;
    }
    case 'CUISINE_VARIETY': {
      // Each *distinct* restaurantId counts once. We treat the restaurantId
      // as the cuisine ID — the brand layer is folded in by the hook when it
      // passes context, but at this level "different cuisine" = different
      // restaurantId.
      const key = order.restaurantId ?? `unknown:${order.id}`;
      const cuisineIds = new Set(meta.cuisineIds ?? []);
      const wasNew = !cuisineIds.has(key);
      cuisineIds.add(key);
      meta.cuisineIds = Array.from(cuisineIds);
      value = wasNew ? prev.value + 1 : prev.value;
      const orderIds = (meta.orderIds ?? []).concat(order.id);
      meta.orderIds = orderIds.slice(-100);
      break;
    }
    case 'WEEKEND_STREAK': {
      if (!isWeekend(new Date(order.placedAt))) {
        return { next: prev, justCompleted: false };
      }
      const thisSunday = sundayISO(new Date(order.placedAt));
      // Older rows may hold the Saturday of that weekend; sundayISO moves it to the Sunday.
      const lastSunday = meta.lastWeekendISO && sundayISO(new Date(meta.lastWeekendISO));
      // First-ever weekend hit
      if (!lastSunday) {
        meta.lastWeekendISO = thisSunday;
        value = 1;
      } else if (thisSunday === lastSunday) {
        // Same weekend — no extra credit, but still record the order.
      } else {
        const daysApart = Math.round((Date.parse(thisSunday) - Date.parse(lastSunday)) / 86_400_000);
        if (daysApart === 7) {
          value = prev.value + 1;
          meta.lastWeekendISO = thisSunday;
        } else if (daysApart > 7) {
          // Gap — streak resets to 1.
          value = 1;
          meta.lastWeekendISO = thisSunday;
        }
      }
      const orderIds = (meta.orderIds ?? []).concat(order.id);
      meta.orderIds = orderIds.slice(-50);
      break;
    }
  }

  const completed = value >= challenge.target;
  const justCompleted = completed && !prev.completed;
  return {
    next: { value: clampTwo(value), metadata: meta, completed },
    justCompleted
  };
}

export function percentComplete(challenge: ChallengeLite, value: number): number {
  const t = Math.max(1, challenge.target);
  return Math.min(100, Math.round((value / t) * 100));
}

// ── DB-aware: refresh on delivered ───────────────────────────────────────

/**
 * Called by the orders state-machine when an order transitions to DELIVERED.
 * Idempotent: safe to call twice for the same order — the per-progress
 * `seenOrders` check de-dupes inside `applyOrderToProgress`.
 *
 * Emits a ChallengeReward + auto-generated Offer for any challenge the
 * customer just completed. The new Offer uses the existing Offer engine for
 * downstream cart redemption, so we don't reinvent code validation, expiry,
 * or per-customer caps.
 */
export async function refreshChallengeProgressForOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { branch: { include: { restaurant: { select: { id: true, brandId: true } } } }, customer: { select: { id: true, phone: true } } }
  });
  if (!order || order.isTest) return;
  const customer = order.customer;
  const restaurantId = order.branch.restaurant.id;
  const brandId = order.branch.restaurant.brandId ?? null;

  const now = new Date();
  const challenges = await (prisma as any).challenge.findMany({
    where: {
      isActive: true,
      validFrom: { lte: now },
      OR: [{ validTo: null }, { validTo: { gt: now } }],
      AND: [
        { OR: [{ restaurantId: null }, { restaurantId }] },
        { OR: [{ brandId: null }, { brandId }] }
      ]
    },
    orderBy: { priority: 'desc' }
  });
  if (challenges.length === 0) return;

  for (const ch of challenges as ChallengeLite[]) {
    // Phone verification gate (fraud prevention).
    if (ch.phoneVerifiedOnly && !customer.phone) continue;
    // Total-issued cap (cost control).
    if (ch.totalLimit != null && ch.totalIssued >= ch.totalLimit) continue;

    const orderCtx: OrderForProgress = {
      id: order.id,
      customerId: customer.id,
      total: Number(order.total),
      placedAt: order.placedAt ?? order.createdAt,
      restaurantId,
      brandId
    };
    if (!orderIsEligible(ch, orderCtx, now)) continue;

    // One order at a time per customer, so two deliveries at the same moment both count.
    const justCompleted = await prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customer.id);
      const key = { challengeId_userId: { challengeId: ch.id, userId: customer.id } };
      const prevState = progressAt(ch, await tx.challengeProgress.findUnique({ where: key }), now);
      const { next, justCompleted } = applyOrderToProgress(ch, prevState, orderCtx, now);
      if (next === prevState) return false; // no change
      const data = {
        value: next.value,
        metadata: next.metadata as Prisma.InputJsonValue,
        completed: next.completed,
        completedAt: next.completed ? new Date() : null,
        lastOrderId: order.id
      };
      await tx.challengeProgress.upsert({ where: key, update: data, create: { challengeId: ch.id, userId: customer.id, ...data } });
      return justCompleted;
    });

    if (justCompleted) {
      await issueRewardForCompletion(ch, customer.id, customer.phone ?? null, order.id);
    }
  }
}

// ── Reward issuance ──────────────────────────────────────────────────────

function generateCouponCode(prefix: string): string {
  const r = Math.random().toString(36).slice(2, 8).toUpperCase();
  const p = prefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return `${p}-${r}`;
}

/**
 * Hand the customer their reward as an Offer row tied through a
 * ChallengeReward. Fraud guards:
 *   - per-customer limit (refuse if already issued perCustomerLimit times, per month or week when it repeats)
 *   - per-phone limit (refuse if same phone already has a reward for this challenge)
 *   - increment Challenge.totalIssued atomically
 */
export async function issueRewardForCompletion(
  challenge: ChallengeLite,
  userId: string,
  phoneSnapshot: string | null,
  triggerOrderId: string | null
) {
  // Refuse if same phone already redeemed (multi-account abuse).
  if (phoneSnapshot) {
    const phoneAbuse = await (prisma as any).challengeReward.count({
      where: { challengeId: challenge.id, phoneSnapshot: { in: [phoneSnapshot, orderedPhoneHash(phoneSnapshot)] }, NOT: { userId } }
    });
    if (phoneAbuse > 0) return null;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + challenge.rewardValidityDays * 86_400_000);
  const code = generateCouponCode(challenge.name);

  return await prisma.$transaction(async (tx: any) => {
    // One reward at a time per challenge, so both limits hold when two orders complete it together.
    await tx.$queryRaw`SELECT "id" FROM "Challenge" WHERE "id" = ${challenge.id} FOR UPDATE`;
    const fresh = await tx.challenge.findUnique({ where: { id: challenge.id }, select: { totalIssued: true, totalLimit: true } });
    if (fresh.totalLimit != null && fresh.totalIssued >= fresh.totalLimit) return null;
    // A monthly or weekly challenge can be won again in the next period.
    const since = periodStart(challenge, now);
    const mine = await tx.challengeReward.count({ where: { challengeId: challenge.id, userId, ...(since ? { issuedAt: { gte: since } } : {}) } });
    if (mine >= challenge.perCustomerLimit) return null;

    // Map ChallengeRewardType → Offer's reward shape.
    const offerData: any = {
      name: `Challenge reward · ${challenge.name}`,
      description: `Auto-issued from "${challenge.name}". Code expires ${istDayKey(expiresAt)}.`,
      type: challenge.rewardType === 'PERCENT_OFF' ? 'PERCENTAGE' : 'FIXED',
      code,
      percentOff: challenge.rewardType === 'PERCENT_OFF' ? Number(challenge.rewardValue) : null,
      flatOff: challenge.rewardType === 'FIXED_OFF' ? Number(challenge.rewardValue) : null,
      // The offer engine and pricing() waive the delivery fee for this one.
      ...(challenge.rewardType === 'FREE_DELIVERY' ? { rewardConfig: { freeDelivery: true } } : {}),
      maxDiscount: challenge.rewardType === 'PERCENT_OFF' && challenge.rewardMaxDiscount ? Number(challenge.rewardMaxDiscount) : null,
      // Also says who pays (settlement.ts): a restaurant's reward works only there and is its own cost; null is paid by Flavrly.
      restaurantId: challenge.restaurantId,
      validFrom: now,
      validTo: expiresAt,
      usageLimit: 1,
      perUserLimit: 1,
      isActive: true,
      autoApply: false, // customer must explicitly apply the code
      stackable: false,
      priority: 50
    };
    const offer = await tx.offer.create({ data: offerData });
    const reward = await tx.challengeReward.create({
      data: {
        challengeId: challenge.id,
        userId,
        offerId: offer.id,
        phoneSnapshot,
        triggerOrderId
      }
    });
    await tx.challenge.update({ where: { id: challenge.id }, data: { totalIssued: { increment: 1 } } });
    return { offer, reward };
  }).then(async (result) => {
    if (result) {
      await audit('challenge.reward.issued' as any, {
        actorId: userId,
        entityType: 'ChallengeReward',
        entityId: result.reward.id,
        before: null,
        after: { offerId: result.offer.id, code: result.offer.code, challengeId: challenge.id }
      });
    }
    return result;
  });
}

// ── Customer-facing listings ─────────────────────────────────────────────

export async function listChallengesForCustomer(userId: string) {
  const now = new Date();
  const challenges = await (prisma as any).challenge.findMany({
    where: {
      isActive: true,
      validFrom: { lte: now },
      OR: [{ validTo: null }, { validTo: { gt: now } }]
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }]
  });
  if (challenges.length === 0) return [];

  const progress = await (prisma as any).challengeProgress.findMany({
    where: { userId, challengeId: { in: challenges.map((c: any) => c.id) } }
  });
  const byChallenge = new Map(progress.map((p: any) => [p.challengeId, p]));

  return challenges.map((c: any) => {
    const p = byChallenge.get(c.id) as any;
    const { value, completed } = progressAt(c, p, now);
    return {
      ...c,
      progress: {
        value,
        percent: percentComplete(c as ChallengeLite, value),
        completed,
        completedAt: completed ? p.completedAt : null
      }
    };
  });
}

export async function listRewardsForCustomer(userId: string) {
  const rewards = await prisma.challengeReward.findMany({
    where: { userId },
    include: { offer: { include: { restaurant: { select: { name: true } } } }, challenge: { select: { id: true, name: true, description: true } } },
    orderBy: { issuedAt: 'desc' }
  });
  // The offer knows whether the code is used, also after a cancelled order gave it back.
  return rewards.map((r) => ({ ...r, redeemed: r.offer.usedCount > 0 }));
}
