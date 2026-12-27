import { tenantAdminOrError } from '@/server/tenancy';
import { razorpayAttention } from '@/server/razorpay/read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await razorpayAttention(restaurant.id));
}
