/**
 * Activate the pending TOTP secret by submitting a current code from the
 * authenticator app. On success, `totpPending` is promoted to `totpSecret`
 * and 2FA becomes enforced at next login.
 *
 * POST { token: '123456' }   — verifies + activates
 * DELETE                      — disables 2FA entirely (must already be enrolled)
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { getPlatformSecurity, setPlatformSecurity, verifyTotp } from '@/server/2fa';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({ token: z.string().min(6).max(8) });

export async function POST(req: NextRequest) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const { token } = parsed;
  const sec = await getPlatformSecurity();
  if (!sec.totpPending) {
    return Response.json({ ok: false, error: 'No pending TOTP setup. Call /setup first.' }, { status: 400 });
  }
  if (!verifyTotp(sec.totpPending, token)) {
    return Response.json({ ok: false, error: 'Invalid code.' }, { status: 400 });
  }
  // Promote pending -> active. Clear pending.
  await setPlatformSecurity({
    ...sec,
    totpSecret: sec.totpPending,
    totpPending: undefined
  });
  await audit('platform.security.totp.activate', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'PlatformSecurity',
    ...requestMeta(req.headers)
  });
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const sec = await getPlatformSecurity();
  await setPlatformSecurity({ ...sec, totpSecret: undefined, totpPending: undefined });
  await audit('platform.security.totp.disable', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'PlatformSecurity',
    ...requestMeta(req.headers)
  });
  return Response.json({ ok: true });
}
