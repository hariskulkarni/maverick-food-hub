/**
 * The saved login of the phone that asks (server/saved-login.ts). Using it is a sign-in: /api/auth/callback/saved-login.
 *
 * POST   { token }  make one for this session, or replace it
 * PATCH             the person is using the app: moves the 7 days. Answers { saved, signedInAt, usedAt, endsAt }
 * DELETE { token? } end it. With a token it needs no session, which may have run out, and ends the session too
 */
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { requestMeta } from '@/server/http/client-ip';
import { rateLimit } from '@/server/http/rate-limit';
import { enableSavedLogin, endSavedLogin, SAVED_TOKEN } from '@/server/saved-login';
import { ADMIN_APP_CLIENT, appSessionEnd } from '@/server/sessions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ token: z.string().regex(SAVED_TOKEN) });
const answer = (body: unknown) => Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
const limit = (req: NextRequest) => rateLimit(req, { name: 'saved-login-change', limit: 30, windowMs: 600_000 });

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.sid) return unauthenticated();
  const rl = await limit(req);
  if (!rl.ok) return rl.response;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'invalid_input' }, { status: 400 });
  return (await enableSavedLogin(session.sid, body.data.token, requestMeta(req.headers)))
    ? answer({ ok: true })
    : forbidden('This account cannot have a saved login. Sign in with your password each time.');
}

export async function PATCH() {
  const session = await auth();
  if (!session?.sid) return unauthenticated();
  const where = { id: session.sid, client: ADMIN_APP_CLIENT, revokedAt: null };
  await prisma.userSession.updateMany({ where, data: { usedAt: new Date() } });
  const row = await prisma.userSession.findFirst({ where });
  if (!row) return forbidden('Only the Flavrly Admin app has a saved login.');
  return answer({ saved: !!row.savedHash, signedInAt: row.signedInAt ?? row.createdAt, usedAt: row.usedAt, endsAt: appSessionEnd(row) });
}

export async function DELETE(req: NextRequest) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (body.success) {
    const rl = await limit(req);
    if (!rl.ok) return rl.response;
    await endSavedLogin(body.data.token, requestMeta(req.headers));
    return answer({ ok: true });
  }
  const session = await auth();
  if (!session?.sid) return unauthenticated();
  const { count } = await prisma.userSession.updateMany({ where: { id: session.sid, savedHash: { not: null } }, data: { savedHash: null } });
  if (count) await audit('auth.saved_login.end', { ...requestMeta(req.headers), actorId: session.user.id, actorRole: session.user.role, entityType: 'User', entityId: session.user.id }).catch(() => {});
  return answer({ ok: true });
}
