/**
 * Customer post-delivery feedback for a single order.
 *
 *   GET    → { feedback, eligibility, windowEndsAt }
 *   POST   → create new feedback (calls canSubmitFeedback gate)
 *   PATCH  → edit existing feedback (calls canEditFeedback gate; sets editedAt)
 *
 * All three require the signed-in customer to be the order's customer.
 * The 48h window math lives in `@/server/feedback`. POST snapshots
 * `windowEndsAt = deliveredAt + FEEDBACK_WINDOW_MS` at create time so
 * later changes to deliveredAt can't extend (or shrink) the window.
 *
 * Audit + storage failures NEVER roll back the mutation.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { log } from '@/server/log';
import { recomputeRiderRatingForOrder } from '@/server/reviews/rider-rating';
import { createOrderFeedback } from '@/server/reviews/order-feedback-submit';
import { onOrderFeedbackSaved } from '@/server/reviews/recovery';
import {
  canSubmitFeedback,
  canEditFeedback,
  findFeedbackByOrder,
  FEEDBACK_WINDOW_MS,
  type FeedbackLite,
  type OrderLite
} from '@/server/feedback';

export const dynamic = 'force-dynamic';

// ── Body schema ──────────────────────────────────────────────────────────

const ISSUE_TAGS = [
  'LATE_DELIVERY',
  'MISSING_ITEM',
  'WRONG_ITEM',
  'COLD_FOOD',
  'PACKAGING_ISSUE',
  'RIDER_BEHAVIOR',
  'FOOD_QUALITY'
] as const;

const Body = z.object({
  foodRating: z.number().int().min(1).max(5).optional(),
  deliveryRating: z.number().int().min(1).max(5).optional(),
  overallRating: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(500).optional(),
  issueTags: z.array(z.enum(ISSUE_TAGS)).max(7).optional(),
  imageUrl: z.string().max(500).optional(),
  shareCommentWithRider: z.boolean().optional(),
  sharePublicly: z.boolean().optional()
}).refine(
  (d) =>
    d.foodRating != null ||
    d.deliveryRating != null ||
    d.overallRating != null ||
    (d.issueTags && d.issueTags.length > 0),
  { message: 'At least one rating or one issue tag is required.' }
);

/** Only a photo this customer uploaded through /api/uploads; staff and public pages load this address. */
function isOwnPhoto(url: string, userId: string): boolean {
  const s3 = process.env.S3_BUCKET ? `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com` : null;
  const at = `/uploads/feedback/${userId}/`;
  return !url.includes('..') && (url.startsWith(at) || (!!s3 && url.startsWith(s3 + at)));
}
const badPhoto = () => Response.json({ error: 'Please upload the photo again.' }, { status: 400 });

/** The customer's own review, without who moderated it and why. */
function forCustomer(f: object | null) {
  if (!f) return null;
  const { moderatedByUserId: _m, moderatedAt: _a, flagReason: _r, replyByUserId: _b, ...rest } = f as Record<string, unknown>;
  return rest as unknown as FeedbackLite;
}

// ── Helpers ──────────────────────────────────────────────────────────────

async function loadOrderLite(orderId: string): Promise<(OrderLite & { code: string }) | null> {
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      code: true,
      customerId: true,
      status: true,
      deliveredAt: true,
      updatedAt: true,
      isTest: true,
      assignment: { select: { deliveredAt: true } }
    }
  });
  if (!o) return null;
  // Prefer assignment.deliveredAt → order.deliveredAt → updatedAt (when DELIVERED).
  const delivered: Date | null =
    o.assignment?.deliveredAt ?? o.deliveredAt ?? (o.status === 'DELIVERED' ? o.updatedAt : null);
  return {
    id: o.id,
    code: o.code,
    customerId: o.customerId,
    status: o.status as string,
    deliveredAt: delivered,
    isTest: o.isTest
  };
}

// ── GET ──────────────────────────────────────────────────────────────────

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });

  const order = await loadOrderLite(id);
  if (!order) return new Response('Not found', { status: 404 });
  if (order.customerId !== session.user.id) return new Response('Forbidden', { status: 403 });

  const feedback = await findFeedbackByOrder(id);
  const eligibility = feedback
    ? canEditFeedback(feedback, session.user.id)
    : canSubmitFeedback(order, null, session.user.id);
  const windowEndsAt = feedback
    ? new Date(feedback.windowEndsAt)
    : order.deliveredAt
    ? new Date(order.deliveredAt.getTime() + FEEDBACK_WINDOW_MS)
    : null;

  return Response.json({ feedback: forCustomer(feedback), eligibility, windowEndsAt });
}

// ── POST (create) ────────────────────────────────────────────────────────

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'invalid', issues: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  const order = await loadOrderLite(id);
  if (!order) return new Response('Not found', { status: 404 });

  const existing = await findFeedbackByOrder(id);
  const elig = canSubmitFeedback(order, existing, session.user.id);
  if (!elig.eligible) {
    return Response.json({ error: 'not_eligible', reason: elig.reason }, { status: 409 });
  }

  if (data.imageUrl && !isOwnPhoto(data.imageUrl, session.user.id)) return badPhoto();

  // order.deliveredAt is guaranteed non-null by canSubmit.
  const { feedback: created } = await createOrderFeedback({
    orderId: id,
    orderCode: order.code,
    customerId: session.user.id,
    deliveredAt: order.deliveredAt!,
    data,
    via: 'order_page'
  });

  return Response.json({ feedback: forCustomer(created) }, { status: 201 });
}

// ── PATCH (edit) ─────────────────────────────────────────────────────────

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'invalid', issues: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  const existing = await findFeedbackByOrder(id);
  const elig = canEditFeedback(existing, session.user.id);
  if (!elig.eligible) {
    return Response.json({ error: 'not_eligible', reason: elig.reason }, { status: 409 });
  }

  // An older photo address may be sent back unchanged.
  if (data.imageUrl && data.imageUrl !== existing!.imageUrl && !isOwnPhoto(data.imageUrl, session.user.id)) return badPhoto();

  const before = {
    foodRating: existing!.foodRating,
    deliveryRating: existing!.deliveryRating,
    overallRating: existing!.overallRating,
    comment: existing!.comment,
    issueTags: existing!.issueTags,
    imageUrl: existing!.imageUrl,
    shareCommentWithRider: existing!.shareCommentWithRider,
    sharePublicly: existing!.sharePublicly
  };

  const updated = await (prisma as any).orderFeedback.update({
    where: { orderId: id },
    data: {
      foodRating: data.foodRating ?? null,
      deliveryRating: data.deliveryRating ?? null,
      overallRating: data.overallRating ?? null,
      comment: data.comment ?? null,
      issueTags: data.issueTags ?? [],
      imageUrl: data.imageUrl ?? null,
      shareCommentWithRider: data.shareCommentWithRider ?? false,
      sharePublicly: data.sharePublicly ?? false,
      editedAt: new Date()
    }
  });

  audit('order.feedback.edited', {
    actorId: session.user.id,
    actorRole: 'CUSTOMER',
    entityType: 'OrderFeedback',
    entityId: updated.id,
    before,
    after: {
      foodRating: updated.foodRating,
      deliveryRating: updated.deliveryRating,
      overallRating: updated.overallRating,
      comment: updated.comment,
      issueTags: updated.issueTags,
      imageUrl: updated.imageUrl,
      shareCommentWithRider: updated.shareCommentWithRider,
      sharePublicly: updated.sharePublicly
    }
  }).catch((e) => log.error({ err: e }, 'feedback edit audit failed'));

  // Recompute also when the delivery rating was cleared or changed.
  if (updated.deliveryRating != null || before.deliveryRating != null) {
    await recomputeRiderRatingForOrder(id).catch((e) => log.error({ err: e }, 'rider rating refresh failed'));
  }

  await onOrderFeedbackSaved({
    orderId: id,
    customerId: session.user.id,
    overallRating: updated.overallRating,
    foodRating: updated.foodRating,
    deliveryRating: updated.deliveryRating,
    comment: updated.comment
  });

  return Response.json({ feedback: forCustomer(updated) });
}
