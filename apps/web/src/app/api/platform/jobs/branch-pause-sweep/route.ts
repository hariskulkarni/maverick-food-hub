/**
 * POST /api/platform/jobs/branch-pause-sweep
 *
 * Reopens restaurants whose timed pause has ended. Run every minute.
 *
 * Auth: SUPER_ADMIN session OR x-internal-secret header matching env.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { secretMatches } from '@/server/http/secret-compare';
import { sweepExpiredPauses } from '@/server/branch-pause';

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

  const result = await sweepExpiredPauses();
  return Response.json({ ok: true, ...result, at: new Date().toISOString() });
}
