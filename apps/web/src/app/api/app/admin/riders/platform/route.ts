/** GET /api/app/admin/riders/platform: /platform/riders for the staff app, without positions and earnings, which its list does not show. */
import { requireCapabilityApi } from '@/server/api-auth';
import { loadRiderApplications, loadRiderDirectory } from '@/server/platform-riders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const superAdmin = gate.user.role === 'SUPER_ADMIN';
  const [riders, applications] = await Promise.all([loadRiderDirectory(), loadRiderApplications()]);
  return Response.json({
    riders: riders.map((r) => ({
      id: r.id, active: r.active, isOnline: r.isOnline, currentLoad: r.currentLoad, rating: r.rating, totalDeliveries: r.totalDeliveries,
      vehicleType: r.vehicleType, vehicleNumber: r.vehicleNumber, approvedAt: r.approvedAt, branch: r.branch, training: r.training,
      user: { id: r.user.id, name: r.user.name, phone: r.user.phone, suspendedAt: r.user.suspendedAt, deletedAt: r.user.deletedAt, isTestAccount: r.user.isTestAccount }
    })),
    applications: applications.map((a) => ({
      id: a.id, name: a.name, phone: a.phone, vehicleType: a.vehicleType, vehicleNumber: a.vehicleNumber, preferredZone: a.preferredZone, notes: a.notes,
      restaurantName: a.restaurant?.name ?? null, agreementVersion: a.agreementVersion, agreementAt: a.agreementAt, createdAt: a.createdAt,
      // Only the person who decides sees it, as on the page.
      ...(superAdmin ? { dateOfBirth: a.dateOfBirth?.toISOString().slice(0, 10) ?? null } : {})
    }))
  }, { headers: { 'Cache-Control': 'no-store' } });
}
