import { tenantAdminOrError } from '@/server/tenancy';
import { razorpayListResponse } from '@/server/razorpay/read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/razorpay/{payments,refunds,disputes,settlements}?cursor=&status= for the caller's active restaurant only. */
export async function GET(req: Request, { params }: { params: Promise<{ list: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return razorpayListResponse((await params).list, restaurant.id, new URL(req.url).searchParams);
}
