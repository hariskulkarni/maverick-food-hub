/**
 * POST /api/geo/resolve { text, near? }: find a pasted address, map link or coordinates.
 * Used by every web search box. Open to guests, with a lower limit, because the
 * restaurant finder and the restaurant sign-up form are open to guests.
 */
import { auth } from '@/server/auth';
import { handleResolve } from '@/server/geo/resolve-request';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await auth();
  return handleResolve(req, session?.user?.id ?? null);
}
