/** POST /api/geo/route { points, alternatives?, avoidHighways? } -> RoutePlan. For staff and riders. Not for fees. */
import { z } from 'zod';
import { auth } from '@/server/rider-auth';
import { unauthenticated, forbidden } from '@/server/api-auth';
import { can } from '@/server/permissions';
import { requireRestaurant } from '@/server/tenancy';
import { planRoute } from '@/server/geo/plan';
import { IndiaPoint, privateJson, tooMany } from '@/server/geo/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ points: z.array(IndiaPoint).min(2).max(10), alternatives: z.boolean().optional(), avoidHighways: z.boolean().optional() });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return unauthenticated();
  const { id, role } = session.user;
  if (role !== 'RIDER' && !can(role, 'ops:read')) {
    if (role !== 'ADMIN' && role !== 'KITCHEN') return forbidden();
    try {
      await requireRestaurant();
    } catch (e) {
      if (e instanceof Response) return e;
      throw e;
    }
  }
  const limited = await tooMany(req, 'geo-route', id, 60);
  if (limited) return limited;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Send 2 to 10 places in India.' }, { status: 400 });
  const { points, ...wishes } = body.data;
  return privateJson(await planRoute(points, wishes));
}
