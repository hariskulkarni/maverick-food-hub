/**
 * POST /api/customer/sessions/terminate-others — revoke all of the signed-in
 * user's sessions except the one that asks.
 */
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { revokeOtherSessions } from '@/server/sessions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function POST() {
  const session = await auth();
  if (!session?.user || !session.sid) {
    return new Response('Unauthorized', { status: 401, headers: NO_STORE });
  }

  const { user, sid } = session;
  const revoked = await prisma.$transaction((tx) => revokeOtherSessions(tx, user.id, sid, 'user_terminated'));

  return Response.json({ ok: true, revoked }, { headers: NO_STORE });
}
