/** What the restaurant's reservations, tables and review kit pages show. Used by the website and by the staff app. */
import { prisma } from '@/server/db';
import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { audit } from '@/server/audit';
import { ensureReviewQr, mintQrCode } from '@/server/qr';
import { qrPngDataUrl, qrScanUrl } from '@/server/qr-image';

interface Place { id: string; dineInEnabled: boolean }

/** null: the restaurant has no branch yet. */
export async function loadReservations(restaurant: Place) {
  const branches = await prisma.branch.count({ where: { restaurantId: restaurant.id } });
  if (!branches) return null;

  const today = istStartOfDay(istTodayKey());
  // Every branch: guests book at the oldest branch that is active, which is another one while the first is switched off.
  const branch = { restaurantId: restaurant.id };
  const include = {
    branch: { select: { name: true } },
    table: { select: { id: true, name: true, capacity: true } },
    customer: { select: { id: true, name: true, phone: true, email: true } }
  };
  const [upcoming, past] = await Promise.all([
    // Guests still at the table stay here, also after midnight.
    prisma.reservation.findMany({ where: { branch, OR: [{ reservedAt: { gte: today } }, { status: 'SEATED' }] }, orderBy: { reservedAt: 'asc' }, include }),
    // shortcut: the newest 200 past bookings, add pages when a restaurant needs older ones
    prisma.reservation.findMany({ where: { branch, reservedAt: { lt: today }, status: { not: 'SEATED' } }, orderBy: { reservedAt: 'desc' }, take: 200, include })
  ]);
  return { dineInEnabled: restaurant.dineInEnabled, showBranch: branches > 1, upcoming, past };
}

/** No branches: the restaurant has none yet. */
export async function loadTables(restaurant: Place) {
  const branches = await prisma.branch.findMany({
    where: { restaurantId: restaurant.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true }
  });
  const tables = branches.length ? await prisma.restaurantTable.findMany({
    where: { branch: { restaurantId: restaurant.id } },
    orderBy: [{ branch: { createdAt: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }]
  }) : [];
  return { dineInEnabled: restaurant.dineInEnabled, branches, tables };
}

export async function loadReviewKit(restaurant: { id: string; name: string; logoUrl: string | null; tagline: string | null }) {
  const { qr } = await ensureReviewQr(restaurant.id);
  const url = qrScanUrl(qr.code);
  return {
    restaurant: { name: restaurant.name, logoUrl: restaurant.logoUrl, tagline: restaurant.tagline },
    qr: { code: qr.code, url, png: await qrPngDataUrl(url, 900), scanCount: qr.scanCount }
  };
}

/** The QR code of one table, made on first use. null: this restaurant has no such table in use. */
export async function tableQr(restaurantId: string, tableId: string, actor: { id?: string; role?: string }) {
  const table = await prisma.restaurantTable.findFirst({
    where: { id: tableId, isActive: true, branch: { restaurantId } },
    select: { id: true, name: true, branchId: true, branch: { select: { name: true } } }
  });
  if (!table) return null;
  let qr = await prisma.qrCode.findFirst({ where: { restaurantId, type: 'TABLE', tableId, isActive: true }, orderBy: { createdAt: 'asc' } });
  if (!qr) {
    qr = await mintQrCode({ restaurantId, type: 'TABLE', branchId: table.branchId, tableId });
    await audit('platform.qr.create', {
      actorId: actor.id, actorRole: actor.role as never, restaurantId, entityType: 'QrCode', entityId: qr.id,
      after: { code: qr.code, type: qr.type, branchId: qr.branchId, tableId: qr.tableId }
    });
  }
  const url = qrScanUrl(qr.code);
  return { table: { name: table.name, branch: table.branch.name }, qr: { code: qr.code, url, png: await qrPngDataUrl(url, 900), scanCount: qr.scanCount } };
}
