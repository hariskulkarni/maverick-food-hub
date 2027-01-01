/** POST /api/r/[slug]/reservations/[id]/cancel : the signed-in guest cancels their own upcoming booking. */
import { Role } from '@prisma/client';
import { auth } from '@/server/auth';
import { cancelOwnReservation } from '@/server/reservations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user || session.user.role !== Role.CUSTOMER) {
    return Response.json({ error: 'Sign in to view your reservations' }, { status: 401 });
  }
  try {
    await cancelOwnReservation(id, session.user.id);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
