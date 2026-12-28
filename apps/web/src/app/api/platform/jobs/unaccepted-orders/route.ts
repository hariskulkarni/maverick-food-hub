/**
 * POST /api/platform/jobs/unaccepted-orders
 *
 * Cancels and refunds orders the restaurant did not accept in time. Run every minute.
 *
 * Auth: SUPER_ADMIN session OR x-internal-secret header matching env.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { secretMatches } from '@/server/http/secret-compare';
import { cancelUnacceptedOrders } from '@/server/unaccepted-orders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const internalSecret = process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get('x-internal-secret');
  const session = await auth();
  const allowed =
    secretMatches(headerSecret, internalSecret) ||
    session?.user?.role === 'SUPER_ADMIN';
  if (!allowed) return new Response('Forbidden', { status: 403 });

  const result = await cancelUnacceptedOrders();
  return Response.json({ ok: true, ...result, at: new Date().toISOString() });
}
