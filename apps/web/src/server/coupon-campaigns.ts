/** Coupon campaigns of one restaurant: the list with its totals, the report and the poster. For the admin pages and the staff app; callers check access first. */
import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { brand } from '@/lib/brand';
import { BRAND_SITE } from '@/lib/brand-print';
import { prisma } from '@/server/db';
import { qrPngDataUrl } from '@/server/qr-image';
import { ORDER_VALUE, orderValue, REVENUE_STATUS_FILTER } from '@/server/reports/revenue';
import type { CampaignRow } from '@/app/admin/coupon-campaigns/campaigns-client';

export async function loadCampaigns(restaurantId: string) {
  const rows = await (prisma as any).couponCampaign.findMany({
    where: { restaurantId },
    orderBy: [{ createdAt: 'desc' }],
    include: {
      offers: {
        select: {
          id: true,
          code: true,
          isActive: true,
          usageLimit: true,
          usedCount: true,
          _count: { select: { redemptions: { where: { order: { status: REVENUE_STATUS_FILTER } } } } }
        }
      }
    }
  });

  const now = Date.now();

  const campaigns: CampaignRow[] = rows.map((c: any) => {
    const offer = c.offers?.[0] ?? null;
    const expired = c.expiresAt && new Date(c.expiresAt).getTime() < now;
    const lifecycle: CampaignRow['lifecycle'] = expired
      ? 'expired'
      : c.status === 'PAUSED'
      ? 'paused'
      : c.status === 'DRAFT'
      ? 'draft'
      : 'active';
    const redeemed = offer?._count?.redemptions ?? 0;
    const conversionRate = redeemed / Math.max(1, c.distributedCount || 0);
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      codePrefix: c.codePrefix,
      channel: c.channel,
      discountType: c.discountType,
      discountValue: Number(c.discountValue),
      maxDiscount: c.maxDiscount != null ? Number(c.maxDiscount) : null,
      minOrderAmount: c.minOrderAmount != null ? Number(c.minOrderAmount) : null,
      maxUses: c.maxUses ?? null,
      perUserLimit: c.perUserLimit,
      validFrom: c.validFrom?.toISOString?.() ?? String(c.validFrom),
      expiresAt: c.expiresAt ? (c.expiresAt.toISOString?.() ?? String(c.expiresAt)) : null,
      distributedCount: c.distributedCount,
      status: c.status,
      lifecycle,
      offer: offer
        ? {
            id: offer.id,
            code: offer.code,
            isActive: offer.isActive,
            usageLimit: offer.usageLimit,
            usedCount: offer.usedCount,
            redemptions: redeemed
          }
        : null,
      conversionRate
    };
  });

  // KPI strip data — Active count, redemptions this month, total revenue, avg conversion
  const monthStart = istStartOfDay(`${istTodayKey().slice(0, 7)}-01`);

  const offerIds = campaigns.flatMap((c) => (c.offer ? [c.offer.id] : []));
  let redemptionsThisMonth = 0;
  let revenueThisMonth = 0;
  if (offerIds.length > 0) {
    const rs = await (prisma as any).offerRedemption.findMany({
      where: { offerId: { in: offerIds }, createdAt: { gte: monthStart }, order: { status: REVENUE_STATUS_FILTER } },
      include: { order: { select: ORDER_VALUE } }
    });
    redemptionsThisMonth = rs.length;
    revenueThisMonth = rs.reduce((acc: number, r: any) => acc + orderValue(r.order), 0);
  }
  const activeCount = campaigns.filter((c) => c.lifecycle === 'active').length;
  const ratesWithData = campaigns.filter((c) => c.distributedCount > 0);
  const avgConversionRate =
    ratesWithData.reduce((acc, c) => acc + (c.offer?.redemptions ?? 0), 0) /
    Math.max(1, ratesWithData.reduce((acc, c) => acc + c.distributedCount, 0));

  return { campaigns, kpis: { activeCount, redemptionsThisMonth, revenueThisMonth, avgConversionRate } };
}

export type RangePreset = '7d' | '30d' | '90d';

function presetToRange(preset: RangePreset): { from: Date; to: Date } {
  const to = new Date();
  const days = preset === '7d' ? 7 : preset === '90d' ? 90 : 30;
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from, to };
}
export const readRange = (v: string | null | undefined): RangePreset => (v === '7d' || v === '90d' ? v : '30d');

/** Null when the restaurant has no such campaign. */
export async function loadCampaignReport(restaurantId: string, id: string, preset: RangePreset) {
  const { from, to } = presetToRange(preset);
  const campaign = await (prisma as any).couponCampaign.findFirst({
    where: { id, restaurantId },
    include: { offers: { select: { id: true, code: true, usageLimit: true } } }
  });
  if (!campaign) return null;

  const offerIds: string[] = (campaign.offers ?? []).map((o: any) => o.id);

  // Pull redemptions in range with the joined order + customer info we need
  const redemptions = offerIds.length
    ? await (prisma as any).offerRedemption.findMany({
        where: { offerId: { in: offerIds }, createdAt: { gte: from, lte: to }, order: { status: REVENUE_STATUS_FILTER } },
        orderBy: { createdAt: 'desc' },
        include: {
          order: {
            select: {
              id: true,
              code: true,
              total: true,
              customer: { select: { phone: true } }
            }
          }
        }
      })
    : [];

  // Aggregate
  let redeemed = 0;
  let totalDiscount = 0;
  let revenue = 0;
  let onlineCount = 0;
  let dineInCount = 0;
  for (const r of redemptions) {
    redeemed += 1;
    totalDiscount += Number(r.amountOff ?? 0);
    revenue += Number(r.order?.total ?? 0);
    if (r.channel === 'DINE_IN') dineInCount += 1;
    else onlineCount += 1;
  }
  const conversionRate = redeemed / Math.max(1, campaign.distributedCount || 0);
  const netRoi = revenue - totalDiscount;

  return {
    from, to, redeemed, totalDiscount, revenue, netRoi, conversionRate, onlineCount, dineInCount,
    name: campaign.name as string,
    channel: campaign.channel as string,
    code: (campaign.offers?.[0]?.code ?? campaign.codePrefix) as string,
    maxUses: campaign.maxUses as number | null,
    distributed: (campaign.distributedCount ?? 0) as number,
    recent: (redemptions as any[]).slice(0, 50).map((r: any) => ({
      id: r.id as string,
      at: r.createdAt as Date,
      phone: maskPhone(r.order?.customer?.phone ?? null),
      orderCode: (r.order?.code ?? null) as string | null,
      dineIn: r.channel === 'DINE_IN',
      total: Number(r.order?.total ?? 0),
      amountOff: Number(r.amountOff ?? 0)
    }))
  };
}

/** What the poster says, with its QR code. Null when the restaurant has no such campaign. */
export async function loadCampaignPoster(restaurant: { id: string; slug: string; name: string }, id: string) {
  const campaign = await prisma.couponCampaign.findFirst({ where: { id, restaurantId: restaurant.id }, include: { offers: true } });
  if (!campaign) return null;
  const code = campaign.offers[0]?.code ?? campaign.codePrefix;
  // The restaurant's own page on the customer site (brand.url, never a hard-coded host), with the code filled in.
  const url = `${brand.url}/r/${restaurant.slug}?code=${encodeURIComponent(code)}`;
  return {
    restaurantName: restaurant.name,
    name: campaign.name,
    channel: campaign.channel as string,
    discountType: campaign.discountType as string,
    discountValue: Number(campaign.discountValue),
    maxDiscount: campaign.maxDiscount != null ? Number(campaign.maxDiscount) : null,
    minOrderAmount: campaign.minOrderAmount != null ? Number(campaign.minOrderAmount) : null,
    perUserLimit: campaign.perUserLimit,
    validFrom: campaign.validFrom,
    expiresAt: campaign.expiresAt,
    code,
    url,
    // Made here: no other service sees the address.
    qr: await qrPngDataUrl(url, 400),
    brand: brand.name,
    site: BRAND_SITE
  };
}

// Mask everything except the last 4 digits — "91*****1234"
function maskPhone(p: string | null): string {
  if (!p) return '—';
  const digits = p.replace(/\D/g, '');
  if (digits.length <= 4) return digits;
  const tail = digits.slice(-4);
  const head = digits.slice(0, Math.min(2, digits.length - 4));
  return `${head}${'*'.repeat(digits.length - head.length - 4)}${tail}`;
}
