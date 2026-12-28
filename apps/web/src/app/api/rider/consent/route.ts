/**
 * POST /api/rider/consent — record that the rider accepted a privacy notice.
 * Body: { kind: 'kyc' | 'location', version }. The version must be the current
 * one, so nobody "accepts" a text they were not shown. Audited.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { RIDER_CONSENT } from '@/lib/rider-consent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(['kyc', 'location']), version: z.string().max(40) });

export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'kind and version are required' }, { status: 400 });
  const { kind, version } = parsed.data;
  if (version !== RIDER_CONSENT[kind].version) {
    return Response.json({ error: 'This notice has changed. Reload and read the new one.' }, { status: 409 });
  }
  const at = new Date();
  const profile = await prisma.riderProfile.update({
    where: { userId: session.user.id },
    data: kind === 'kyc' ? { kycConsentVersion: version, kycConsentAt: at } : { locationConsentVersion: version, locationConsentAt: at },
    select: { id: true },
  });
  await audit('rider.consent', {
    actorId: session.user.id,
    actorRole: 'RIDER',
    entityType: 'RiderProfile',
    entityId: profile.id,
    after: { kind, version, at: at.toISOString() },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent'),
  });
  return Response.json({ ok: true, kind, version, acceptedAt: at.toISOString() });
}
