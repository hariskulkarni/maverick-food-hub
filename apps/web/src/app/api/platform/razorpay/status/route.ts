import { requireSuperAdminApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { razorpaySetupStatus } from '@/server/payments/razorpay-creds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/platform/razorpay/status?restaurantId= (super admin). */
export async function GET(req: Request) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const restaurantId = new URL(req.url).searchParams.get('restaurantId');
  if (!restaurantId) return Response.json({ error: 'restaurantId is required.' }, { status: 400 });
  if (!(await prisma.restaurant.count({ where: { id: restaurantId } }))) return Response.json({ error: 'Restaurant not found.' }, { status: 404 });
  return Response.json(await razorpaySetupStatus(restaurantId));
}
