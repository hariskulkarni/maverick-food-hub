/** GET /api/app/admin/guests/reservations: the bookings page (/admin/reservations) for the staff app. `noBranch`: nothing to book yet. */
import { loadReservations } from '@/server/guest-pages';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Booking = NonNullable<Awaited<ReturnType<typeof loadReservations>>>['past'][number];
const row = (r: Booking) => ({
  id: r.id, code: r.code, partySize: r.partySize, reservedAt: r.reservedAt, durationMin: r.durationMin, status: r.status,
  depositAmount: Number(r.depositAmount), depositPaid: r.depositPaid, discountPct: r.discountPct, customerNotes: r.customerNotes,
  branch: r.branch, table: r.table, customer: r.customer && { name: r.customer.name, phone: r.customer.phone }
});

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const data = await loadReservations(restaurant);
  return Response.json(
    data ? { ...data, noBranch: false, upcoming: data.upcoming.map(row), past: data.past.map(row) }
      : { noBranch: true, dineInEnabled: restaurant.dineInEnabled, showBranch: false, upcoming: [], past: [] },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
