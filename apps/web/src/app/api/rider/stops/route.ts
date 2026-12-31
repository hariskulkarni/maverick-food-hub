/** POST /api/rider/stops { lat, lng } -> StopPlan: the rider's accepted orders in the best order, each pickup before its own drop. A body, so the rider's position stays out of access logs. */
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { planStops } from '@/server/geo/plan';
import { IndiaPoint, privateJson, tooMany } from '@/server/geo/request';
import { riderJobs } from '@/server/geo/rider-jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const limited = await tooMany(req, 'rider-stops', session.user.id, 20);
  if (limited) return limited;
  const from = IndiaPoint.safeParse(await req.json().catch(() => null));
  if (!from.success) return Response.json({ error: 'Send where you are.' }, { status: 400 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
  return privateJson(await planStops(from.data, profile ? await riderJobs(profile.id) : []));
}
