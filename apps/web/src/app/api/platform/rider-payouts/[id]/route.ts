/**
 * PATCH /api/platform/rider-payouts/:id
 * Body: { status: 'PAID' | 'FAILED'; reference?: string; note?: string }
 *
 * Settles a rider withdrawal request. Only REQUESTED / PROCESSING payouts can
 * be moved to a terminal state; PAID needs the bank's UTR in `reference`. Stamps `processedAt`. Audited.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Bank transfer reference: 12 digits for UPI/IMPS, 16 characters for NEFT, 22 for RTGS. */
const UTR = /^[A-Za-z0-9]{12,22}$/;

const Body = z.object({
  status: z.enum(['PAID', 'FAILED']),
  reference: z.string().max(120).optional().nullable(),
  note: z.string().max(500).optional().nullable()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'status must be PAID or FAILED' }, { status: 400 });
  const data = { ...parsed.data, reference: parsed.data.reference?.trim() || null };
  if (data.status === 'PAID' && !UTR.test(data.reference ?? '')) {
    return Response.json({ error: 'Enter the bank UTR (12 to 22 letters and digits) to mark this payout as paid.' }, { status: 400 });
  }

  const before = await prisma.riderPayout.findUnique({ where: { id } });
  if (!before) return new Response('Not found', { status: 404 });

  // P1-6: conditional settle — only a still-open payout can move, so a late
  // FAILED can never overwrite PAID (which would make paid money withdrawable
  // again) and two admins can't both settle the same request.
  const res = await prisma.$transaction(async (tx) => {
    if (data.status === 'PAID') {
      // One bank transfer pays one request. The lock makes two people with the same UTR wait for each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'rider-payout-utr:' + data.reference!.toUpperCase()}))`;
      const used = await tx.riderPayout.findFirst({
        where: { id: { not: id }, status: 'PAID', reference: { equals: data.reference!, mode: 'insensitive' } },
        select: { id: true },
      });
      if (used) return null;
    }
    return tx.riderPayout.updateMany({
      where: { id, status: { in: ['REQUESTED', 'PROCESSING'] } },
      data: {
        status: data.status,
        processedAt: new Date(),
        reference: data.reference ?? before.reference,
        note: data.note ?? before.note
      }
    });
  });
  if (!res) return Response.json({ error: 'This UTR is already used for another payout. Check the number in your bank or UPI app.' }, { status: 409 });
  if (res.count === 0) {
    const now = await prisma.riderPayout.findUnique({ where: { id }, select: { status: true } });
    return new Response(`Payout already ${now?.status ?? before.status}`, { status: 409 });
  }
  const after = await prisma.riderPayout.findUniqueOrThrow({ where: { id } });

  await audit('rider.payout.settle', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderPayout',
    entityId: id,
    before: { status: before.status, amount: Number(before.amount) },
    after: { status: after.status, reference: after.reference },
    ipAddress: clientIp(req.headers),
    userAgent: req.headers.get('user-agent') ?? null
  });

  return Response.json({
    id: after.id,
    status: after.status,
    reference: after.reference,
    note: after.note,
    processedAt: after.processedAt
  });
}
