/** POST /api/customer/reorder/[orderId]: the customer's own past order as cart lines at today's prices. */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { buildReorder } from '@/server/reorder';

export const dynamic = 'force-dynamic';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const cart = await buildReorder((await params).orderId, session.user.id);
  return cart ? Response.json(cart) : new Response('Not found', { status: 404 });
}
