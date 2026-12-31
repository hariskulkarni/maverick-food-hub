/** POST /api/rider/places/resolve { text, near? }: place search in the rider app. */
import { auth } from '@/server/rider-auth';
import { handleResolve } from '@/server/geo/resolve-request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  return handleResolve(req, session.user.id);
}
