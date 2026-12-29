/**
 * /api/rider/incidents
 *
 * GET  — the rider's incident reports, newest first.
 * POST — file a new incident report (status OPEN). Type is validated against
 *        the IncidentType enum; location + photo are optional.
 */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { platformOpsUsers, pushToStaff } from '@/server/safety/staff-alert';
import { isIncidentType, isOwnIncidentPhotoUrl, ownAssignmentId, toFiniteNumber, toTrimmedString } from '@/server/rider-safety';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function serialize(r: {
  id: string;
  assignmentId: string | null;
  type: string;
  status: string;
  description: string;
  lat: number | null;
  lng: number | null;
  photoUrl: string | null;
  resolution: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: r.id,
    assignmentId: r.assignmentId,
    type: r.type,
    status: r.status,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    photoUrl: r.photoUrl,
    resolution: r.resolution,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) return new Response('No rider profile', { status: 404 });

  const incidents = await prisma.riderIncidentReport.findMany({
    where: { riderId: profile.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return Response.json({ incidents: incidents.map(serialize) });
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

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

  if (!isIncidentType(b.type)) {
    return Response.json({ error: 'A valid incident type is required.' }, { status: 400 });
  }
  const description = toTrimmedString(b.description);
  if (!description) {
    return Response.json({ error: 'A description is required.' }, { status: 400 });
  }

  // Only photos this rider uploaded through /api/rider/incidents/photo.
  const photoUrl = toTrimmedString(b.photoUrl) ?? null;
  if (photoUrl && !isOwnIncidentPhotoUrl(photoUrl, profile.id)) {
    return Response.json({ error: 'Upload the photo first, then submit the report.' }, { status: 400 });
  }

  const assignmentId = await ownAssignmentId(b.assignmentId, profile.id);
  if (assignmentId === false) return Response.json({ error: 'That delivery is not one of yours.' }, { status: 400 });

  const incident = await prisma.riderIncidentReport.create({
    data: {
      riderId: profile.id,
      type: b.type,
      status: 'OPEN',
      description,
      lat: toFiniteNumber(b.lat) ?? null,
      lng: toFiniteNumber(b.lng) ?? null,
      assignmentId,
      photoUrl,
    },
  });

  // The report is saved either way; tell the rider only what really reached staff.
  const label = b.type.replaceAll('_', ' ').toLowerCase();
  const alerted = await platformOpsUsers()
    .then((staff) =>
      pushToStaff(
        staff.map((u) => u.id),
        { title: `Rider incident: ${label}`, body: 'A rider filed an incident report. Open it and follow up.', url: '/platform/rider-incidents', tag: `incident-${incident.id}` },
        'rider.incident.staff',
      ),
    )
    .catch(() => ({ targets: 0, sent: 0 }));

  return Response.json({ incident: serialize(incident), staffAlerted: alerted.sent }, { status: 201 });
}
