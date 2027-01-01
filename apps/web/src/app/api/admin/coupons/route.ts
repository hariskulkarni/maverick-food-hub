/**
 * Restaurant-admin coupons API.
 *
 *   GET  /api/admin/coupons         – list coupons scoped to the caller's restaurant
 *                                     (i.e. all coupons whose branch belongs to the
 *                                     restaurant, plus any with branchId=null but
 *                                     "owned" by this restaurant via convention).
 *   POST /api/admin/coupons         – create a coupon; auto-uppercases the code,
 *                                     attaches it to the restaurant's first branch
 *                                     when no branchId is provided.
 *
 * Every mutation is recorded via audit() so disputes can be reconstructed.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { auth } from '@/server/auth';
import { tenantAdminOrError } from '@/server/tenancy';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { STAFF_BRANCH_ORDER } from '@/server/branch-pause';
import { parseOrJsonError } from '@/server/zod-helpers';
import { codeText, couponNumbers, CODE_TAKEN, dateText, periodError } from './_schema';

const Body = z.object({
  code: codeText,
  description: z.string().max(500).optional().nullable(),
  ...couponNumbers,
  validFrom: dateText.optional().nullable(),
  validTo: dateText.optional().nullable(),
  branchId: z.string().optional().nullable(),
  isActive: z.boolean().optional()
});

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest) {
  const r = await tenantAdminOrError();
  if (r instanceof Response) return r;
  const branches = await prisma.branch.findMany({ where: { restaurantId: r.id }, select: { id: true } });
  const branchIds = branches.map((b) => b.id);
  const coupons = await prisma.coupon.findMany({
    where: { branchId: { in: branchIds } },
    orderBy: { createdAt: 'desc' }
  });
  return Response.json({ coupons });
}

export async function POST(req: NextRequest) {
  const r = await tenantAdminOrError();
  if (r instanceof Response) return r;
  const session = await auth();
  const raw = await req.json().catch(() => null);
  const data = parseOrJsonError(Body, raw);
  if (data instanceof Response) return data;

  // Resolve branchId: prefer explicit, else first active branch of this restaurant.
  let branchId = data.branchId ?? null;
  if (branchId) {
    const owned = await prisma.branch.findFirst({ where: { id: branchId, restaurantId: r.id }, select: { id: true } });
    if (!owned) return new Response('Branch not in this restaurant', { status: 403 });
  } else {
    const b = await prisma.branch.findFirst({ where: { restaurantId: r.id }, orderBy: STAFF_BRANCH_ORDER, select: { id: true } });
    branchId = b?.id ?? null;
  }

  // Normalise: at least one of flatOff/percentOff must be set; the other is null.
  const flatOff = data.flatOff && data.flatOff > 0 ? data.flatOff : null;
  const percentOff = data.percentOff && data.percentOff > 0 ? data.percentOff : null;
  if (!flatOff && !percentOff) return new Response('Provide flatOff or percentOff', { status: 400 });

  const validFrom = data.validFrom ? new Date(data.validFrom) : new Date();
  const validTo = data.validTo ? new Date(data.validTo) : null;
  const problem = periodError(validFrom, validTo);
  if (problem) return Response.json({ error: problem, reason: 'bad_period' }, { status: 400 });

  const code = data.code;
  const existing = await prisma.coupon.findUnique({ where: { code }, select: { id: true } });
  if (existing) return Response.json(CODE_TAKEN, { status: 409 });

  let created;
  try {
    created = await prisma.coupon.create({
      data: {
        code,
        description: data.description ?? null,
        branchId,
        flatOff: flatOff as any,
        percentOff: percentOff,
        minOrderAmount: data.minOrderAmount != null ? (data.minOrderAmount as any) : null,
        maxDiscount: data.maxDiscount != null ? (data.maxDiscount as any) : null,
        usageLimit: data.usageLimit === undefined ? 1000 : data.usageLimit,
        perUserLimit: data.perUserLimit ?? 1,
        validFrom,
        validTo,
        isActive: data.isActive ?? true
      }
    });
  } catch (e) {
    // Lost a race with another tenant creating the same code.
    if ((e as { code?: string })?.code === 'P2002') return Response.json(CODE_TAKEN, { status: 409 });
    throw e;
  }

  await audit('coupon.create', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: r.id,
    entityType: 'Coupon',
    entityId: created.id,
    after: serialise(created),
    ipAddress: clientIp(req.headers),
    userAgent: req.headers.get('user-agent') ?? undefined
  });

  return Response.json(created);
}

function serialise<T extends Record<string, any>>(obj: T) {
  return JSON.parse(JSON.stringify(obj));
}
