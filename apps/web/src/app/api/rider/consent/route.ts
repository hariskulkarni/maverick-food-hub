/**
 * POST /api/rider/consent — record that the rider accepted a privacy notice or the rider agreement.
 * Body: { kind: 'kyc' | 'location' | 'agreement', version }. The version must be one that
 * is still shown somewhere, so nobody "accepts" a text they were not shown. Audited.
 *
 * GET /api/rider/consent — the rider agreement in every language, and whether this rider accepted it.
 * `agreement` is null while the text is a draft.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth, riderForbidden } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { asLocale } from '@/i18n/locale';
import { ACCEPTED_VERSIONS, RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(['kyc', 'location', 'agreement']), version: z.string().max(40), language: z.enum(['en', 'te']).optional() });

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();
  if (!RIDER_AGREEMENT_APPROVED) return Response.json({ agreement: null }, { headers: { 'Cache-Control': 'no-store' } });
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: session.user.id },
    select: { agreementVersion: true, agreementAt: true },
  });
  const accepted = profile?.agreementVersion === RIDER_AGREEMENT.version;
  return Response.json(
    { agreement: { ...RIDER_AGREEMENT, accepted, acceptedAt: accepted ? profile.agreementAt : null } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return riderForbidden();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'kind and version are required' }, { status: 400 });
  const { kind, version } = parsed.data;
  if (!ACCEPTED_VERSIONS[kind].includes(version) || (kind === 'agreement' && !RIDER_AGREEMENT_APPROVED)) {
    return Response.json({ error: 'This notice has changed. Reload and read the new one.' }, { status: 409 });
  }
  const at = new Date();
  // The app does not send the language it showed: it is the one in the rider's preferences.
  const language = kind !== 'agreement' ? undefined : parsed.data.language
    ?? asLocale((await prisma.riderPreferences.findFirst({ where: { rider: { userId: session.user.id } }, select: { preferredLanguage: true } }))?.preferredLanguage);
  const profile = await prisma.riderProfile.update({
    where: { userId: session.user.id },
    data:
      kind === 'kyc' ? { kycConsentVersion: version, kycConsentAt: at }
      : kind === 'location' ? { locationConsentVersion: version, locationConsentAt: at }
      : { agreementVersion: version, agreementAt: at, agreementLanguage: language },
    select: { id: true },
  });
  await audit('rider.consent', {
    actorId: session.user.id,
    actorRole: 'RIDER',
    entityType: 'RiderProfile',
    entityId: profile.id,
    after: { kind, version, language, at: at.toISOString() },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent'),
  });
  return Response.json({ ok: true, kind, version, acceptedAt: at.toISOString() });
}
