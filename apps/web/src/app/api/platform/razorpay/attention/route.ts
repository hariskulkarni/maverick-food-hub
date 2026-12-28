import { requireSuperAdminApi } from '@/server/api-auth';
import { razorpayAttention } from '@/server/razorpay/read';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  return Response.json(await razorpayAttention(new URL(req.url).searchParams.get('restaurantId') || null));
}
