import { requireTenantAdmin } from '@/server/tenancy';
import { loadReservations } from '@/server/guest-pages';
import { ReservationsClient } from './reservations-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Reservations' };
export const dynamic = 'force-dynamic';

export default async function ReservationsPage() {
  const restaurant = await requireTenantAdmin();
  const data = await loadReservations(restaurant);
  if (!data) return <NoBranchNotice />;

  return (
    <ReservationsClient
      dineInEnabled={data.dineInEnabled}
      showBranch={data.showBranch}
      upcoming={JSON.parse(JSON.stringify(data.upcoming))}
      past={JSON.parse(JSON.stringify(data.past))}
    />
  );
}
