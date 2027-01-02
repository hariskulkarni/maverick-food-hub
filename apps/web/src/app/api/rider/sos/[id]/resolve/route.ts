/**
 * POST /api/rider/sos/[id]/resolve
 *
 * Marks an SOS alert as RESOLVED ("I'm safe"). The alert must belong to the
 * authenticated rider; resolving an already-resolved alert is a no-op that
 * still returns the current row.
 */
import { NextRequest } from 'next/server';
import { auth, riderForbidden } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { toTrimmedString } from '@/server/rider-safety';
import { serializeRiderSos } from '@/server/safety/sos';
import { changed } from '@/server/changes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const { id } = await params;

  const alert = await prisma.sosAlert.findUnique({ where: { id } });
  if (!alert || alert.riderId !== profile.id) {
    return new Response('SOS alert not found', { status: 404 });
  }

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const resolvedNote = toTrimmedString((body as Record<string, unknown>)?.resolvedNote) ?? null;

  // Already resolved / cancelled — return as-is rather than overwriting history.
  if (alert.status !== 'ACTIVE') {
    return Response.json({ alert: serializeRiderSos(alert) });
  }

  const updated = await prisma.sosAlert.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      resolvedNote,
    },
  });

  changed('riders');
  return Response.json({ alert: serializeRiderSos(updated) });
}
