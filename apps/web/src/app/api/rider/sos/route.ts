/**
 * /api/rider/sos
 *
 * POST — trigger an SOS panic alert. Captures the rider's location (if sent)
 *        and creates an ACTIVE SosAlert. Idempotent: if the rider already has
 *        an ACTIVE alert, the existing one is returned instead of a duplicate.
 *        A new alert goes to platform staff and the rider's emergency contacts;
 *        `alert.delivery` says what each of those really did.
 * GET  — the rider's currently ACTIVE alert, or `{ active: null }`.
 */
import { auth, riderForbidden } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { ownAssignmentId, toFiniteNumber, toTrimmedString } from '@/server/rider-safety';
import { runSosRound, serializeRiderSos, SOS_RESPONSE_WAIT_MS } from '@/server/safety/sos';
import { changed } from '@/server/changes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const active = await prisma.sosAlert.findFirst({
    where: { riderId: profile.id, status: 'ACTIVE' },
    orderBy: { triggeredAt: 'desc' },
  });

  return Response.json({ active: active ? serializeRiderSos(active) : null });
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const b = (body ?? {}) as Record<string, unknown>;

  // Don't stack duplicate panic alerts — return the one that's already live.
  const existing = await prisma.sosAlert.findFirst({
    where: { riderId: profile.id, status: 'ACTIVE' },
    orderBy: { triggeredAt: 'desc' },
  });
  if (existing) {
    return Response.json({ alert: serializeRiderSos(existing), alreadyActive: true });
  }

  const alert = await prisma.sosAlert.create({
    data: {
      riderId: profile.id,
      // A wrong or unreadable delivery id is left out; it must never stop a call for help.
      assignmentId: (await ownAssignmentId(b.assignmentId, profile.id).catch(() => null)) || null,
      lat: toFiniteNumber(b.lat) ?? null,
      lng: toFiniteNumber(b.lng) ?? null,
      note: toTrimmedString(b.note) ?? null,
      status: 'ACTIVE',
    },
  });

  changed('riders');
  // The alert row is already saved. Wait briefly so the rider sees real results;
  // a slow provider keeps running and the app's next poll picks the result up.
  await Promise.race([runSosRound(alert.id), new Promise((r) => setTimeout(r, SOS_RESPONSE_WAIT_MS))]);
  const latest = (await prisma.sosAlert.findUnique({ where: { id: alert.id } }).catch(() => null)) ?? alert;
  const out = serializeRiderSos(latest);

  return Response.json({ alert: out, alreadyActive: false, contactsNotified: out.delivery.contactsReached }, { status: 201 });
}
