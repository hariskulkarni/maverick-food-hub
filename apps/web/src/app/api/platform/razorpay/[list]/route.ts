import { requireSuperAdminApi } from '@/server/api-auth';
import { razorpayListResponse } from '@/server/razorpay/read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/platform/razorpay/{payments,refunds,disputes,settlements}?cursor=&status=&restaurantId= (super admin). */
export async function GET(req: Request, { params }: { params: Promise<{ list: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const query = new URL(req.url).searchParams;
  return razorpayListResponse((await params).list, query.get('restaurantId') || null, query);
}
