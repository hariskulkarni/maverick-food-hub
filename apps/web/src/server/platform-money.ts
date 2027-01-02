/** What the money pages of /platform show. The pages and the staff app read the same figures from here; callers check the permission. */
import { istStartOfDay } from '@/lib/ist';
import { payoutIsLate } from '@/lib/rider-payout-due';
import { PLATFORM_RESTAURANT_ID } from './2fa';
import { decryptField } from './crypto';
import { prisma } from './db';
import { getEffectivePayoutRule } from './payouts';
import { listPendingVpaRequests } from './pg/receiving-accounts';
import { UNDECIDED_FAILED_TRIP } from './rider-trip-pay';

const REAL = { order: { isTest: false } }; // nobody has to hand over the cash of a test order

export async function loadPayoutRules() {
  const [{ platformRule: rule }, history, stats] = await Promise.all([
    getEffectivePayoutRule(),
    prisma.deliveryPayoutRule.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 20 }),
    prisma.riderAssignment.aggregate({
      where: { status: 'DELIVERED', deliveredAt: { gte: new Date(Date.now() - 30 * 86_400_000) }, order: { isTest: false } },
      _avg: { earningsAmt: true },
      _count: true,
      _sum: { earningsAmt: true }
    })
  ]);
  return { rule, history, stats: { deliveries: stats._count, avg: Number(stats._avg.earningsAmt ?? 0), sum: Number(stats._sum.earningsAmt ?? 0) } };
}

export async function loadCodTotals() {
  const [pendingAgg, collectedTodayAgg, mismatches] = await Promise.all([
    prisma.codCollection.aggregate({
      where: { ...REAL, status: { in: ['PENDING_COLLECTION', 'PARTIAL_COLLECTED'] } },
      _sum: { amountToCollect: true }
    }),
    prisma.codCollection.aggregate({
      where: { ...REAL, collectedAt: { gte: istStartOfDay() }, status: { in: ['COLLECTED', 'PARTIAL_COLLECTED', 'DEPOSIT_PENDING', 'RECONCILED'] } },
      _sum: { amountCollected: true }
    }),
    prisma.codCollection.count({ where: { ...REAL, status: 'MISMATCH' } })
  ]);
  return { pending: Number(pendingAgg._sum.amountToCollect ?? 0), collectedToday: Number(collectedTodayAgg._sum.amountCollected ?? 0), mismatches };
}

export async function loadCodCollections() {
  const [collections, riders, kpi] = await Promise.all([
    prisma.codCollection.findMany({
      where: REAL,
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { code: true, total: true } },
        rider: { select: { id: true, user: { select: { name: true, phone: true } } } }
      },
      take: 500
    }),
    prisma.riderProfile.findMany({
      where: { approvedAt: { not: null } },
      orderBy: { user: { name: 'asc' } },
      select: { id: true, user: { select: { name: true, phone: true } } }
    }),
    loadCodTotals()
  ]);
  return { collections, riders: riders.map((r) => ({ id: r.id, name: r.user.name, phone: r.user.phone })), kpi };
}

const REASON: Record<string, string> = {
  CUSTOMER_CHANGED_MIND: 'Customer refused the order',
  CUSTOMER_WRONG_ADDRESS: 'Wrong address',
  CUSTOMER_UNREACHABLE: 'Customer could not be reached',
  RIDER_VEHICLE_ISSUE: 'Problem with the rider’s vehicle',
  RIDER_PERSONAL_EMERGENCY: 'Rider had an emergency',
  OTHER: 'Other reason'
};

export async function loadRiderPayouts() {
  const [payouts, requestedAgg, paidAgg, failedCount, failedTrips] = await Promise.all([
    prisma.riderPayout.findMany({
      orderBy: [{ status: 'asc' }, { requestedAt: 'desc' }], // open requests first, so a late one is always in the list
      take: 500,
      include: { rider: { include: { user: { select: { name: true, phone: true } } } } }
    }),
    prisma.riderPayout.aggregate({ where: { status: 'REQUESTED' }, _sum: { amount: true }, _count: true }),
    prisma.riderPayout.aggregate({ where: { status: 'PAID' }, _sum: { amount: true } }),
    prisma.riderPayout.count({ where: { status: 'FAILED' } }),
    prisma.riderAssignment.findMany({
      where: UNDECIDED_FAILED_TRIP,
      orderBy: { assignedAt: 'asc' },
      take: 100,
      select: {
        id: true, earningsAmt: true, tipAmt: true,
        rider: { select: { user: { select: { name: true, phone: true } } } },
        order: { select: { code: true, cancelReason: true, cancellationReason: true } }
      }
    })
  ]);
  return {
    rows: payouts.map((p) => ({
      id: p.id,
      riderId: p.riderId,
      amount: Number(p.amount),
      status: p.status,
      method: p.method,
      upiId: decryptField(p.upiId),
      reference: p.reference,
      note: p.note,
      requestedAt: p.requestedAt.toISOString(),
      processedAt: p.processedAt ? p.processedAt.toISOString() : null,
      late: (p.status === 'REQUESTED' || p.status === 'PROCESSING') && payoutIsLate(p.requestedAt),
      rider: { name: p.rider.user.name, phone: p.rider.user.phone }
    })),
    kpi: {
      requested: Number(requestedAgg._sum.amount ?? 0),
      requestedCount: requestedAgg._count,
      paid: Number(paidAgg._sum.amount ?? 0),
      failed: failedCount
    },
    trips: failedTrips.map((t) => ({
      id: t.id,
      code: t.order.code,
      rider: t.rider.user.name ?? t.rider.user.phone ?? '—',
      amount: Number(t.earningsAmt) - Number(t.tipAmt),
      why: [...new Set([t.order.cancellationReason && (REASON[t.order.cancellationReason] ?? t.order.cancellationReason), t.order.cancelReason !== t.order.cancellationReason && t.order.cancelReason])].filter(Boolean).join(' · ')
    }))
  };
}

/** Every restaurant a settlement or a Razorpay list can be asked for. */
export const listMoneyRestaurants = () =>
  prisma.restaurant.findMany({ where: { id: { not: PLATFORM_RESTAURANT_ID } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });

export async function loadYoupi() {
  const [cred, requests] = await Promise.all([
    prisma.integrationCredential.findUnique({
      where: { restaurantId_provider: { restaurantId: PLATFORM_RESTAURANT_ID, provider: 'YOUPI' } },
      select: { status: true, summary: true },
    }),
    prisma.youpiFeatureRequest.findMany({
      orderBy: { requestedAt: 'desc' },
      take: 500,
      include: { restaurant: { select: { name: true } } },
    }),
  ]);
  return {
    configured: cred?.status === 'CONNECTED',
    summary: (cred?.summary as Record<string, unknown> | null) ?? null,
    requests: requests.map((r) => ({
      id: r.id,
      restaurantId: r.restaurantId,
      restaurantName: r.restaurant?.name ?? r.restaurantId,
      status: r.status as string,
      requestedAt: r.requestedAt.toISOString(),
    })),
  };
}

export async function loadYoupiAccounts() {
  const [accounts, requests, pendingVpa] = await Promise.all([
    prisma.pgReceivingAccount.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true,
        restaurantId: true,
        gatewayMerchantId: true,
        vpa: true,
        legalEntityName: true,
        ifsc: true,
        accountLast4: true,
        status: true,
        verificationMethod: true,
        verifiedAt: true,
        verifiedById: true,
        disabledForNewAt: true,
        createdById: true,
        createdAt: true,
      },
    }),
    prisma.youpiFeatureRequest.findMany({
      where: { status: { in: ['APPROVED', 'REQUESTED'] } },
      select: { restaurantId: true, status: true, restaurant: { select: { name: true } } },
      take: 500,
    }),
    listPendingVpaRequests(),
  ]);
  const names = new Map(
    (
      await prisma.restaurant.findMany({
        where: { id: { in: [...new Set(accounts.map((a) => a.restaurantId))] } },
        select: { id: true, name: true },
      })
    ).map((r) => [r.id, r.name]),
  );
  return {
    restaurants: requests.map((r) => ({ id: r.restaurantId, name: r.restaurant?.name ?? r.restaurantId, featureStatus: r.status as string })),
    pendingVpa,
    accounts: accounts.map((a) => ({
      ...a,
      restaurantName: names.get(a.restaurantId) ?? a.restaurantId,
      verifiedAt: a.verifiedAt?.toISOString() ?? null,
      disabledForNewAt: a.disabledForNewAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
