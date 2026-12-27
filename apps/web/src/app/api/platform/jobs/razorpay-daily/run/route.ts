/**
 * POST /api/platform/jobs/razorpay-daily/run
 * Cron, once a day: settlements, reconciliation rows and disputes for every account.
 * Auth: SUPER_ADMIN session OR x-internal-secret matching INTERNAL_CRON_SECRET.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { secretMatches } from '@/server/http/secret-compare';
import { runRazorpayDaily } from '@/server/razorpay/daily';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const internalSecret = process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get('x-internal-secret');
  if (!secretMatches(headerSecret, internalSecret) && (await auth())?.user?.role !== 'SUPER_ADMIN') {
    return new Response('Forbidden', { status: 403 });
  }
  const result = await runRazorpayDaily();
  return Response.json({ ok: true, ...result, at: new Date().toISOString() });
}
