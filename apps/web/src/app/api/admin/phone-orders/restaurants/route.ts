import { auth } from '@/server/auth';
import { prisma } from '@/server/db';

export const dynamic = 'force-dynamic';

/** The restaurants an admin assistant can take phone orders for. A restaurant's own admin needs no list. */
export async function GET() {
  const role = (await auth())?.user?.role;
  if (role !== 'ADMIN_ASSIST') return Response.json({ error: 'Only an admin assistant can choose a restaurant.', reason: 'role' }, { status: role ? 403 : 401 });
  const rows = await prisma.restaurant.findMany({
    where: { status: 'ACTIVE', branches: { some: {} } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, branches: { orderBy: { createdAt: 'asc' }, select: { id: true, name: true, city: true } } },
  });
  return Response.json({ restaurants: rows }, { headers: { 'Cache-Control': 'no-store' } });
}
