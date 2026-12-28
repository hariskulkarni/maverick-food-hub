/**
 * POST /api/platform/jobs/razorpay/run
 * Cron, every minute: replays stored webhooks, checks open payments, finishes captures and refunds.
 * Auth: SUPER_ADMIN session OR x-internal-secret matching INTERNAL_CRON_SECRET.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { secretMatches } from '@/server/http/secret-compare';
import { runRazorpaySweep } from '@/server/jobs/razorpay-sweep';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const internalSecret = process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get('x-internal-secret');
  if (!secretMatches(headerSecret, internalSecret) && (await auth())?.user?.role !== 'SUPER_ADMIN') {
    return new Response('Forbidden', { status: 403 });
  }
  const result = await runRazorpaySweep();
  return Response.json({ ok: true, ...result, at: new Date().toISOString() });
}
