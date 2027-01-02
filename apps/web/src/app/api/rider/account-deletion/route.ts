/**
 * /api/rider/account-deletion
 *   GET  — when the rider asked for deletion (or null) and what must be settled first
 *   POST — ask for the account and documents to be deleted. Opens one support
 *          ticket and alerts platform staff; repeating it is a no-op.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { clientIp } from '@/server/http/client-ip';
import { deletionBlockers } from '@/server/rider-deletion';
import { platformOpsUsers, pushToStaff } from '@/server/safety/staff-alert';
import { DELETION_TICKET_SUBJECT } from '@/lib/rider-consent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function rider() {
  const session = await auth({ paused: true });
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id }, select: { id: true, deletionRequestedAt: true } });
  if (!profile) return new Response('No rider profile', { status: 404 });
  return { session, profile };
}

export async function GET() {
  const r = await rider();
  if (r instanceof Response) return r;
  return Response.json({
    requestedAt: r.profile.deletionRequestedAt?.toISOString() ?? null,
    settleFirst: await deletionBlockers(r.profile.id),
  });
}

export async function POST(req: NextRequest) {
  const r = await rider();
  if (r instanceof Response) return r;
  const { session, profile } = r;
  const now = new Date();
  const settleFirst = await deletionBlockers(profile.id);

  const won = await prisma.$transaction(async (tx) => {
    const claimed = await tx.riderProfile.updateMany({ where: { id: profile.id, deletionRequestedAt: null }, data: { deletionRequestedAt: now } });
    if (claimed.count === 0) return false;
    await tx.riderSupportTicket.create({
      data: {
        riderId: profile.id,
        subject: DELETION_TICKET_SUBJECT,
        category: 'ACCOUNT',
        status: 'OPEN',
        messages: { create: { fromRider: true, authorName: session.user.name ?? null, body: 'Please delete my rider account and my identity documents.' } },
      },
    });
    return true;
  });
  if (won) {
    await audit('rider.deletion.request', {
      actorId: session.user.id, actorRole: 'RIDER', entityType: 'RiderProfile', entityId: profile.id, ipAddress: clientIp(req.headers) ?? null,
    });
    const staff = await platformOpsUsers().catch(() => []);
    await pushToStaff(
      staff.map((u) => u.id),
      { title: 'Rider asked to delete their account', body: 'Open Rider support to settle and complete it.', url: '/platform/rider-support', tag: `rider-delete-${profile.id}` },
      'rider.deletion.staff',
    );
  }
  return Response.json({ requestedAt: (profile.deletionRequestedAt ?? now).toISOString(), settleFirst }, { status: won ? 201 : 200 });
}
