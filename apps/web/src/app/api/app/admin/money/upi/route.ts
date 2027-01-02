/** GET /api/app/admin/money/upi: /admin/settings/youpi for the staff app. Only the UPI IDs leave the saved settings, nothing else of them. */
import { prisma } from '@/server/db';
import { getConfig } from '@/server/integrations';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const request = await prisma.youpiFeatureRequest.findUnique({ where: { restaurantId: restaurant.id }, select: { status: true } });
  const cfg = request?.status === 'APPROVED' ? await getConfig(restaurant.id, 'YOUPI') : null;
  return Response.json(
    { status: request?.status ?? 'NONE', receivingVpa: cfg?.receivingVpa ?? '', pendingVpa: cfg?.pendingReceivingVpa ?? '' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
