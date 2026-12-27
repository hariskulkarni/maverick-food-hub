import { tenantAdminOrError } from '@/server/tenancy';
import { razorpaySetupStatus } from '@/server/payments/razorpay-creds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  return Response.json(await razorpaySetupStatus(restaurant.id));
}
