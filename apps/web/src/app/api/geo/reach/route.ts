/**
 * POST /api/geo/reach { branchId, minutes } -> { enabled, area }: where a scooter gets to from the branch in that time,
 * as a GeoJSON Feature. Only a suggestion for the zone editor: nothing is saved, and no fee or delivery check reads it.
 */
import { z } from 'zod';
import { auth } from '@/server/auth';
import { unauthenticated } from '@/server/api-auth';
import { can } from '@/server/permissions';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { engineConfigured, engineReach } from '@/server/geo/engine';
import { privateJson, tooMany } from '@/server/geo/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ branchId: z.string().min(1).max(64), minutes: z.number().int().min(5).max(45) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return unauthenticated();
  const platform = can(session.user.role, 'ops:read');
  const restaurant = platform ? null : await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const limited = await tooMany(req, 'geo-reach', session.user.id, 20);
  if (limited) return limited;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Choose a branch and 5 to 45 minutes.' }, { status: 400 });
  const { branchId, minutes } = body.data;
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { restaurantId: true, latitude: true, longitude: true } });
  if (!branch || (restaurant && branch.restaurantId !== restaurant.id)) return Response.json({ error: 'Branch not found.' }, { status: 404 });
  if (branch.latitude == null || branch.longitude == null) return Response.json({ error: 'Set the branch location on the map first.' }, { status: 409 });
  if (!engineConfigured()) return privateJson({ enabled: false, area: null });
  try {
    const geometry = await engineReach({ lat: branch.latitude, lng: branch.longitude }, minutes);
    return privateJson({ enabled: true, area: { type: 'Feature', properties: { minutes }, geometry } });
  } catch {
    return Response.json({ error: 'The road service did not answer. Draw the area yourself, or try again in a minute.' }, { status: 503 });
  }
}
