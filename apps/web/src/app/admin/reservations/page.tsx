import { requireTenantAdmin } from '@/server/tenancy';
import { prisma } from '@/server/db';
import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { ReservationsClient } from './reservations-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Reservations' };
export const dynamic = 'force-dynamic';

export default async function ReservationsPage() {
  const restaurant = await requireTenantAdmin();
  const branch = await prisma.branch.findFirst({
    where: { restaurantId: restaurant.id },
    orderBy: { createdAt: 'asc' }
  });
  if (!branch) return <NoBranchNotice />;

  const today = istStartOfDay(istTodayKey());
  const include = {
    table: { select: { id: true, name: true, capacity: true } },
    customer: { select: { id: true, name: true, phone: true, email: true } }
  };
  const [upcoming, past] = await Promise.all([
    // Guests still at the table stay here, also after midnight.
    prisma.reservation.findMany({ where: { branchId: branch.id, OR: [{ reservedAt: { gte: today } }, { status: 'SEATED' }] }, orderBy: { reservedAt: 'asc' }, include }),
    // shortcut: the newest 200 past bookings, add pages when a restaurant needs older ones
    prisma.reservation.findMany({ where: { branchId: branch.id, reservedAt: { lt: today }, status: { not: 'SEATED' } }, orderBy: { reservedAt: 'desc' }, take: 200, include })
  ]);

  return (
    <ReservationsClient
      dineInEnabled={restaurant.dineInEnabled}
      upcoming={JSON.parse(JSON.stringify(upcoming))}
      past={JSON.parse(JSON.stringify(past))}
    />
  );
}
