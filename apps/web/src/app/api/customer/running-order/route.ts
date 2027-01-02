/** GET /api/customer/running-order: the signed-in customer's own running order, for the bar on the shop pages. */
import { auth } from '@/server/auth';
import { runningOrder } from '@/server/running-order';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return new Response('Unauthorized', { status: 401 });
  return Response.json({ order: await runningOrder(session.user.id) });
}
