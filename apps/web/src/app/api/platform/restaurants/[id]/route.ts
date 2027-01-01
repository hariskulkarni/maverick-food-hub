import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { requireCapabilityApi, requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { log } from '@/server/log';
import { requestMeta } from '@/server/http/client-ip';
import { revalidateRestaurantSurfaces } from '@/server/revalidate';
import { REVENUE_STATUS_FILTER } from '@/server/reports/revenue';
import { getReadiness } from '@/server/onboarding';
import { MAX_COMMISSION_PCT } from '@/lib/platform-fees';
import { isReservedSlug } from '@/server/restaurant-wizard';

/** Money rows of a restaurant's orders. Any of them means it may not be deleted for good. */
async function moneyRecords(branchIds: string[]) {
  const where = { order: { branchId: { in: branchIds } } };
  const [payments, refunds, cod, walletTxns, loyaltyTxns, bonusLedger] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.refund.count({ where }),
    prisma.codCollection.count({ where }),
    prisma.walletTransaction.count({ where }),
    prisma.loyaltyTransaction.count({ where }),
    prisma.signupBonusLedger.count({ where })
  ]);
  return { payments, refunds, cod, walletTxns, loyaltyTxns, bonusLedger };
}

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const r = await prisma.restaurant.findUnique({
    where: { id },
    // Only what the restaurants drawer shows: no tax, bank or legal fields.
    select: {
      id: true, slug: true, name: true, tagline: true, cuisine: true, status: true, approvedAt: true, deletedAt: true, rejectedReason: true,
      commissionPct: true, parentId: true,
      // DTO: never ship the owner's passwordHash / TOTP secrets.
      owner: { select: { id: true, name: true, email: true, phone: true, role: true } },
      parent: { select: { id: true, name: true, slug: true } },
      children: { orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true, status: true } },
      branches: {
        select: {
          id: true, name: true, line1: true, city: true, postalCode: true, serviceRadiusKm: true, taxRatePct: true, isActive: true,
          fssaiLicenseNumber: true, fssaiExpiresOn: true, fssaiLicenseImageUrl: true,
          _count: { select: { menuItems: true, orders: { where: { status: REVENUE_STATUS_FILTER } } } }
        }
      },
      members: { select: { user: { select: { id: true, name: true, email: true, role: true } } } },
      integrations: { select: { provider: true, status: true, lastTestedAt: true } }
    }
  });
  if (!r) return new Response('Not found', { status: 404 });

  const branchIds = r.branches.map((b) => b.id);
  const thirty = new Date(Date.now() - 30 * 86_400_000);
  const [orders30dAgg, topItems] = await Promise.all([
    prisma.order.aggregate({
      where: { branchId: { in: branchIds }, placedAt: { gte: thirty }, status: REVENUE_STATUS_FILTER },
      _sum: { total: true },
      _count: true
    }),
    prisma.orderItem.groupBy({
      by: ['menuItemId'],
      where: {
        menuItemId: { not: null },
        order: { branchId: { in: branchIds }, placedAt: { gte: thirty }, status: REVENUE_STATUS_FILTER }
      },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5
    })
  ]);

  const itemIds = topItems.map((t) => t.menuItemId!).filter(Boolean);
  const items = await prisma.menuItem.findMany({ where: { id: { in: itemIds } } });
  const topItemRows = topItems.map((t) => {
    const m = items.find((i) => i.id === t.menuItemId);
    return { id: t.menuItemId!, name: m?.name ?? 'Unknown', soldQty: t._sum.quantity ?? 0, imageUrl: m?.imageUrl, price: Number(m?.price ?? 0) };
  });

  return Response.json({
    restaurant: r,
    metrics30d: { gmv: Number(orders30dAgg._sum.total ?? 0), orders: orders30dAgg._count },
    topItems: topItemRows,
    // Shown beside Approve and Go live. The owner's Go live needs them; the main admin may open the restaurant without.
    failingChecks: r.deletedAt || (r.status !== 'PENDING' && r.status !== 'REJECTED') ? [] : (await getReadiness(id)).checks.filter((c) => c.required && !c.ok).map(({ key, label, detail }) => ({ key, label, detail })),
    // Only an archived restaurant offers the permanent delete.
    hasMoneyRecords: !!r.deletedAt && Object.values(await moneyRecords(branchIds)).some((n) => n > 0)
  });
}

/**
 * Super-admin-only identity edits.
 *
 * Allowed fields:
 *   • name           — display name (required ≥ 1 char, max 120)
 *   • tagline        — short hook under the name (max 240)
 *   • cuisine        — one-line cuisine label (max 60)
 *   • slug           — URL slug → /r/<slug>; lowercase a-z and 0-9 only;
 *                      must stay unique across restaurants. Changing it BREAKS
 *                      any printed QR codes / saved links — the UI surfaces a
 *                      confirm before sending.
 *   • commissionPct  — platform's cut, 0 to MAX_COMMISSION_PCT; a higher stored value may stay
 *   • rejectedReason — used by the reject lifecycle action
 *
 * Empty-string is treated as "clear this optional field" for tagline/cuisine.
 */
const SLUG_RE = /^[a-z0-9]{2,64}$/;

const PatchBody = z.object({
  name:           z.string().trim().min(1, 'Name required').max(120).optional(),
  tagline:        z.string().trim().max(240).nullable().optional(),
  cuisine:        z.string().trim().max(60).nullable().optional(),
  slug:           z.string().trim().toLowerCase().regex(SLUG_RE, 'The web address may have only small letters and digits, 2 to 64, without hyphens.').optional(),
  commissionPct:  z.number().min(0).max(100).optional(),
  rejectedReason: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;

  let body: any;
  try { body = await req.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }

  const parsed = PatchBody.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message || 'Invalid input' }, { status: 400 });
  }
  const data = parsed.data;

  // Don't issue a no-op update — also lets us audit the diff cleanly.
  const before = await prisma.restaurant.findUnique({
    where: { id },
    select: { id: true, name: true, tagline: true, cuisine: true, slug: true, commissionPct: true },
  });
  if (!before || id === PLATFORM_RESTAURANT_ID) return new Response('Not found', { status: 404 });

  // Normalize empty strings on optional text fields to null (clears the column).
  const next: Record<string, any> = {};
  if (data.name !== undefined && data.name !== before.name) next.name = data.name;
  if (data.tagline !== undefined) {
    const v = data.tagline === '' ? null : data.tagline;
    if (v !== before.tagline) next.tagline = v;
  }
  if (data.cuisine !== undefined) {
    const v = data.cuisine === '' ? null : data.cuisine;
    if (v !== before.cuisine) next.cuisine = v;
  }
  if (data.slug !== undefined && data.slug !== before.slug) next.slug = data.slug;
  if (data.commissionPct !== undefined && data.commissionPct !== Number(before.commissionPct)) {
    if (data.commissionPct > MAX_COMMISSION_PCT) return Response.json({ error: `Commission must be 0 to ${MAX_COMMISSION_PCT}%.` }, { status: 400 });
    next.commissionPct = data.commissionPct;
  }
  if (data.rejectedReason !== undefined) next.rejectedReason = data.rejectedReason;

  if (Object.keys(next).length === 0) {
    return Response.json({ ok: true, unchanged: true });
  }

  // Pre-check slug uniqueness so we can return a clean error message instead
  // of letting Prisma's P2002 bubble up as a 500.
  if (typeof next.slug === 'string') {
    if (isReservedSlug(next.slug)) return Response.json({ error: 'This address is reserved for Flavrly. Choose another one.' }, { status: 400 });
    const taken = await prisma.restaurant.findFirst({
      where: { slug: next.slug, NOT: { id } },
      select: { id: true },
    });
    if (taken) {
      return Response.json({ error: `Slug "${next.slug}" is already in use by another restaurant.` }, { status: 409 });
    }
  }

  try {
    await prisma.restaurant.update({ where: { id }, data: next });
  } catch (e: any) {
    if (e?.code === 'P2002') {
      return Response.json({ error: 'Slug is already in use.' }, { status: 409 });
    }
    throw e;
  }

  // Identity / commission changed — bust list, dashboard and BOTH storefront
  // slugs (old + new, in case the slug itself changed).
  revalidateRestaurantSurfaces(before.slug, typeof next.slug === 'string' ? next.slug : undefined);

  // Audit identity changes — these are sensitive (rebranding, URL change).
  const identityFields = ['name', 'tagline', 'cuisine', 'slug'] as const;
  const changedIdentity = identityFields.filter((k) => k in next);
  if (changedIdentity.length > 0) {
    await audit('restaurant.settings.update', {
      actorId: session.user.id,
      actorRole: session.user.role,
      restaurantId: id,
      entityType: 'Restaurant',
      entityId: id,
      before: Object.fromEntries(changedIdentity.map((k) => [k, (before as any)[k]])),
      after: Object.fromEntries(changedIdentity.map((k) => [k, next[k]])),
    });
  }
  // Commission is money: record who changed it and from what.
  if ('commissionPct' in next && Number(before.commissionPct) !== next.commissionPct) {
    await audit('restaurant.commission.update', {
      actorId: session.user.id,
      actorRole: session.user.role,
      restaurantId: id,
      entityType: 'Restaurant',
      entityId: id,
      ...requestMeta(req.headers),
      before: { commissionPct: Number(before.commissionPct) },
      after: { commissionPct: next.commissionPct },
    });
  }

  return Response.json({ ok: true });
}


/**
 * DELETE /api/platform/restaurants/[id] — super-admin PERMANENT delete.
 * Cascade: only Order→Branch and Branch→Restaurant are Restrict; everything
 * else (menu, reservations, tables, offers, QR codes, integrations, members,
 * favorites, happy-hours, coupons) cascades or set-nulls at the DB level. So
 * we delete orders → branches → restaurant inside one transaction.
 *
 * Guard: refuses (409) if the restaurant has ANY orders unless `?force=1`,
 * so order/payment history can't be wiped by accident.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const force = new URL(req.url).searchParams.get('force') === '1';

  const target = await prisma.restaurant.findUnique({ where: { id }, select: { slug: true, name: true } });
  if (!target || id === PLATFORM_RESTAURANT_ID) return new Response('Not found', { status: 404 });
  const branches = await prisma.branch.findMany({ where: { restaurantId: id }, select: { id: true } });
  const branchIds = branches.map((b) => b.id);

  if (branchIds.length) {
    const orderCount = await prisma.order.count({ where: { branchId: { in: branchIds } } });
    // H31: even with ?force=1, refuse to hard-delete when financial records exist.
    // Deleting orders cascade-deletes Payment/Refund/CodCollection while
    // WalletTransaction/LoyaltyTransaction/SignupBonusLedger only SetNull — the
    // opposing entries vanish and Wallet.balance can no longer be reconstructed
    // from its own ledger. Reconcile/retain the money trail before deletion.
    if (orderCount > 0) {
      const counts = await moneyRecords(branchIds);
      if (Object.values(counts).some((n) => n > 0)) {
        return Response.json(
          {
            error: 'has_financial_history',
            detail: 'This restaurant has payment/refund/wallet/loyalty/bonus records. Reconcile and retain those ledgers before deletion.',
            counts
          },
          { status: 409 }
        );
      }
      if (!force) return Response.json({ error: 'has_orders', orderCount }, { status: 409 });
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (branchIds.length) await tx.order.deleteMany({ where: { branchId: { in: branchIds } } });
      await tx.branch.deleteMany({ where: { restaurantId: id } });
      await tx.restaurant.delete({ where: { id } });
    });
  } catch (e) {
    log.error({ err: e, restaurantId: id }, 'restaurant delete failed');
    return Response.json({ error: 'delete_failed' }, { status: 500 });
  }

  await audit('restaurant.delete', {
    actorId: gate.user.id,
    actorRole: gate.user.role,
    entityType: 'Restaurant',
    entityId: id,
    ...requestMeta(req.headers),
    before: { name: target.name, slug: target.slug, branches: branchIds.length, force },
  });
  revalidateRestaurantSurfaces(target.slug);
  return Response.json({ ok: true });
}
