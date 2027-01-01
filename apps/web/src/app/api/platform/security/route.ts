/**
 * Platform security settings — GET (status) + PATCH (allowlist / lockout).
 *
 * NEVER returns the TOTP secret. The secret is only ever surfaced once,
 * during the /totp/setup flow, and never again.
 */

import { isIP } from 'node:net';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { getPlatformSecurity, ipMatchesAllowlist, setPlatformSecurity } from '@/server/2fa';
import { getOtpMode, setOtpMode, realOtpDeliveryConfigured, otpDemoAllowed } from '@/server/otp';
import { audit } from '@/server/audit';
import { dataRetentionEnabled, previewDataRetention, setDataRetentionEnabled } from '@/server/data-retention';
import { clientIp, requestMeta } from '@/server/http/client-ip';
import { parseOrJsonError } from '@/server/zod-helpers';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const sec = await getPlatformSecurity();
  return Response.json({
    totpEnabled: Boolean(sec.totpSecret),
    totpPending: Boolean(sec.totpPending),
    allowlist: sec.allowlist ?? [],
    lockoutMinutes: sec.lockoutMinutes ?? 15,
    otpMode: await getOtpMode()
  });
}

/** What ipMatchesAllowlist can match: one address, or an IPv4 range. */
function isAllowlistEntry(s: string): boolean {
  if (!s.includes('/')) return isIP(s) !== 0;
  const [base, bits, ...rest] = s.split('/');
  return rest.length === 0 && isIP(base!) === 4 && /^\d{1,2}$/.test(bits!) && Number(bits) <= 32;
}

const PatchBody = z.object({
  allowlist: z
    .array(z.string().trim())
    .max(200)
    .transform((l) => l.filter(Boolean))
    .refine((l) => l.every(isAllowlistEntry), 'Each line must be an IP address or an IPv4 range like 10.0.0.0/8.')
    .optional(),
  lockoutMinutes: z.number().int().min(1).max(1440).optional(),
  otpMode: z.enum(['demo', 'production']).optional(),
  dataRetention: z.boolean().optional(),
  /** The person saw that the allowlist leaves out their own address and saves it anyway. */
  confirmOwnIpMissing: z.boolean().optional()
});

export async function PATCH(req: NextRequest) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const parsed = parseOrJsonError(PatchBody, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const body = parsed;
  // C9: refuse to switch OTP into demo mode while a real SMS/WhatsApp provider
  // is configured — demo surfaces live OTP codes to any caller for any number.
  if (body.otpMode === 'demo' && realOtpDeliveryConfigured()) {
    return Response.json(
      { error: 'Cannot enable OTP demo mode while a real SMS/WhatsApp provider is configured — it would surface live OTP codes.' },
      { status: 400 }
    );
  }
  if (body.otpMode === 'demo' && !otpDemoAllowed()) {
    return Response.json({ error: 'OTP demo mode is only available on a demo deployment.' }, { status: 400 });
  }
  const [before, otpModeBefore] = await Promise.all([getPlatformSecurity(), getOtpMode()]);
  // Send only the fields in this request: setPlatformSecurity deletes a key passed as undefined.
  const { allowlist, lockoutMinutes, confirmOwnIpMissing } = body;
  const ownIp = clientIp(req.headers) ?? '';
  const changed = !!allowlist && allowlist.join() !== (before.allowlist ?? []).join();
  if (changed && allowlist.length > 0 && !confirmOwnIpMissing && !(ownIp && ipMatchesAllowlist(ownIp, allowlist))) {
    return Response.json(
      { code: 'own_ip_missing', error: `Your own address ${ownIp || '?'} is not in the IP allowlist. You could not sign in again from here.` },
      { status: 409 }
    );
  }
  if (allowlist || lockoutMinutes) {
    await setPlatformSecurity({ ...(allowlist && { allowlist }), ...(lockoutMinutes && { lockoutMinutes }) });
  }
  if (body.otpMode) await setOtpMode(body.otpMode);
  if (body.dataRetention !== undefined) {
    // Recorded with the row counts the admin was shown, because switching on leads to permanent deletion.
    // A failed count must not stop someone from switching it off.
    const [was, due] = await Promise.all([dataRetentionEnabled(), previewDataRetention().catch(() => [])]);
    await setDataRetentionEnabled(body.dataRetention, session.user.id);
    await audit('platform.data_retention.update', {
      actorId: session.user.id,
      actorRole: session.user.role,
      entityType: 'DataRetention',
      ...requestMeta(req.headers),
      before: { enabled: was },
      after: { enabled: body.dataRetention, due: Object.fromEntries(due.map((r) => [r.key, r.due])) }
    });
    if (Object.keys(body).length === 1) return Response.json({ ok: true });
  }
  await audit('platform.security.update', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'PlatformSecurity',
    ...requestMeta(req.headers),
    before: { allowlistCount: before.allowlist?.length ?? 0, lockoutMinutes: before.lockoutMinutes ?? null, otpMode: otpModeBefore },
    after: {
      allowlistCount: (allowlist ?? before.allowlist)?.length ?? 0,
      lockoutMinutes: lockoutMinutes ?? before.lockoutMinutes ?? null,
      otpMode: body.otpMode ?? otpModeBefore
    }
  });
  return Response.json({ ok: true });
}
