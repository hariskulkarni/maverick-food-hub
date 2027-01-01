import { requireTenantAdmin } from '@/server/tenancy';
import { prisma } from '@/server/db';
import { istStartOfDay, istTodayKey } from '@/lib/ist';
import { ReservationsClient } from './reservations-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Reservations' };
export const dynamic = 'force-dynamic';

export default async function ReservationsPage() {
  const restaurant = await requireTenantAdmin();
  const branches = await prisma.branch.count({ where: { restaurantId: restaurant.id } });
  if (!branches) return <NoBranchNotice />;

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

  return (
    <ReservationsClient
      dineInEnabled={restaurant.dineInEnabled}
      showBranch={branches > 1}
      upcoming={JSON.parse(JSON.stringify(upcoming))}
      past={JSON.parse(JSON.stringify(past))}
    />
  );
}
