/** POST /api/rider/route { assignmentId, lat, lng } -> RoutePlan to the next stop of the rider's own order, and before pickup also `onward` to the customer. The server picks the stop. A body, so the rider's position stays out of access logs. */
import { z } from 'zod';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { planRoute } from '@/server/geo/plan';
import { IndiaPoint, privateJson, tooMany } from '@/server/geo/request';
import { riderJob } from '@/server/geo/rider-jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = IndiaPoint.and(z.object({ assignmentId: z.string().min(1).max(64) }));

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const limited = await tooMany(req, 'rider-route', session.user.id, 30);
  if (limited) return limited;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Send the order and where you are.' }, { status: 400 });
  const { assignmentId, lat, lng } = body.data;
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
  const job = profile && (await riderJob(profile.id, assignmentId));
  if (!job) return new Response('Not found', { status: 404 });
  const next = job.pickup ?? job.drop;
  if (!next) return Response.json({ error: 'This stop has no place on the map. Use the written address.' }, { status: 409 });
  const [plan, onward] = await Promise.all([
    planRoute([{ lat, lng }, next], { alternatives: true }, next.label),
    job.pickup && job.drop ? planRoute([job.pickup, job.drop], {}, job.drop.label) : undefined
  ]);
  return privateJson({ ...plan, ...(onward ? { onward } : {}) });
}
