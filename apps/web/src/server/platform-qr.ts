/** Every active restaurant with its QR codes, for /platform/qr and the staff app. The caller checks that it is a super admin. */
import { prisma } from './db';
import { qrPngDataUrl, qrScanUrl } from './qr-image';

/** `images: false` leaves the pictures out. */
export async function loadPlatformQr({ images = true } = {}) {
  // Every active restaurant with all of its QRs + branches. We deliberately
  // include even those with zero QRs so the page surfaces the gap.
  const restaurants = await prisma.restaurant.findMany({
    where: { status: 'ACTIVE' },
    orderBy: [{ name: 'asc' }],
    include: {
      branches: { where: { isActive: true }, select: { id: true, name: true, slug: true, city: true } },
      qrCodes: { orderBy: [{ createdAt: 'desc' }] },
    },
  });

  // Pre-render scannable QR PNGs server-side so the client gets ready data URLs.
  const groups = await Promise.all(
    restaurants.map(async (r) => {
      const qrs = await Promise.all(
        r.qrCodes.map(async (q) => {
          const url = qrScanUrl(q.code);
          return { ...q, url, qrPng: images ? await qrPngDataUrl(url, 160) : '' };
        }),
      );
      const scans = qrs.reduce((s, q) => s + q.scanCount, 0);
      const hasRestaurantQr = qrs.some((q) => q.type === 'RESTAURANT' && q.isActive);
      // Map branch -> first active branch QR (so we don't double-mint).
      const branchQrIds = new Set(qrs.filter((q) => q.type === 'BRANCH' && q.branchId && q.isActive).map((q) => q.branchId!));
      return { restaurant: r, qrs, scans, hasRestaurantQr, branchQrIds };
    }),
  );

  const totals = groups.reduce(
    (a, g) => ({
      scans: a.scans + g.scans,
      active: a.active + g.qrs.filter((q) => q.isActive).length,
      missing: a.missing + (g.hasRestaurantQr ? 0 : 1),
    }),
    { scans: 0, active: 0, missing: 0 },
  );

  // Sort: restaurants missing a RESTAURANT QR first (so the gap is obvious), then by name.
  groups.sort((a, b) => {
    if (a.hasRestaurantQr !== b.hasRestaurantQr) return a.hasRestaurantQr ? 1 : -1;
    return a.restaurant.name.localeCompare(b.restaurant.name);
  });
  return { groups, totals };
}
