/**
 * GET /api/rider/me
 *
 * Lightweight self-status endpoint for the rider account sheet. Returns the
 * online flag and the last heartbeat timestamp so the UI can show a fresh
 * "Last GPS ping: 12s ago" without polling the heartbeat write endpoint.
 *
 * Also returns the rider's sourcing identity — `riderType` and, for DEDICATED
 * riders, the restaurant they belong to — so the native app can show whether
 * the rider is on the fleet or dedicated to a specific restaurant.
 *
 * `deviceFields` tells the app which phone status fields this server reads, and
 * `agreement` whether to ask the rider. Nothing here blocks going online.
 */
import { auth, readRiderBearer, sessionExpiredResponse } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { DEVICE_FIELDS_VERSION } from '@/server/rider-insights/device';
import { RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  // P1-11: a dead Bearer token gets an explicit 401 the app turns into a clean
  // "please sign in again" (older builds also sign out on 401/403).
  if ((await readRiderBearer()).kind === 'invalid') return sessionExpiredResponse();
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: {
      id: true,
      isOnline: true,
      riderType: true,
      agreementVersion: true,
      // Pull the dedicated restaurant (if any) so we can echo {id,name}.
      dedicatedRestaurant: { select: { id: true, name: true } },
      // Profile photo lives on the User row.
      user: { select: { avatarUrl: true } }
    }
  });
  const shared = {
    deviceFields: DEVICE_FIELDS_VERSION,
    // Absent: the app asks nothing and shows no agreement row.
    ...(RIDER_AGREEMENT_APPROVED ? { agreement: { version: RIDER_AGREEMENT.version, accepted: profile?.agreementVersion === RIDER_AGREEMENT.version } } : {})
  };
  if (!profile) {
    // No profile yet — default to a FLEET shape so the native app always gets
    // a consistent object.
    return Response.json({
      online: false,
      lastSeenAt: null,
      riderType: 'FLEET',
      dedicatedRestaurant: null,
      avatarUrl: null,
      ...shared
    });
  }
  const hb = await prisma.riderHeartbeat.findUnique({
    where: { riderId: profile.id },
    select: { lastSeenAt: true }
  });
  return Response.json({
    online: profile.isOnline,
    lastSeenAt: hb?.lastSeenAt?.toISOString() ?? null,
    riderType: profile.riderType,
    dedicatedRestaurant: profile.dedicatedRestaurant
      ? { id: profile.dedicatedRestaurant.id, name: profile.dedicatedRestaurant.name }
      : null,
    avatarUrl: profile.user?.avatarUrl ?? null,
    ...shared
  });
}
