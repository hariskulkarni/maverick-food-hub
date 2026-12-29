/**
 * POST /api/orders/[id]/tip — always refused. Nothing here charges the customer, so a tip accepted
 * after checkout would become rider pay that nobody paid. A tip needs its own checkout payment first.
 */
import { auth } from '@/server/auth';

export async function POST() {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  return new Response('Tips are not available in the app. Nothing was charged.', { status: 409 });
}
