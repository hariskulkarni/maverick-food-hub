/**
 * The saved login of the kitchen tablet that asks (server/saved-login.ts). Using it: /api/auth/callback/saved-login.
 *
 * POST   { token }  make one for this session, or replace it
 * DELETE { token? } end it, the same as in the admin app
 */
import type { NextRequest } from 'next/server';
import { forbidden } from '@/server/api-auth';
import { requestMeta } from '@/server/http/client-ip';
import { rateLimit } from '@/server/http/rate-limit';
import { noStore, requireKitchen } from '@/server/kitchen-app';
import { enableSavedLogin, SAVED_TOKEN } from '@/server/saved-login';
import { KITCHEN_APP_CLIENT } from '@/server/sessions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await requireKitchen();
  if (session instanceof Response) return session;
  const sid = session.sid ?? '';
  const rl = await rateLimit(req, { name: 'kitchen-saved-login', key: sid, ignoreIp: true, limit: 30, windowMs: 600_000 });
  if (!rl.ok) return rl.response;
  const token = ((await req.json().catch(() => null)) as { token?: unknown } | null)?.token;
  if (typeof token !== 'string' || !SAVED_TOKEN.test(token)) return Response.json({ error: 'invalid_input' }, { status: 400 });
  return (await enableSavedLogin(sid, token, requestMeta(req.headers), KITCHEN_APP_CLIENT))
    ? noStore({ ok: true })
    : forbidden('This account cannot have a saved login. Sign in with your password each time.');
}

export { DELETE } from '@/app/api/app/admin/saved-login/route';
