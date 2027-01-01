/**
 * Rider support ticket — single-ticket operations.
 *   GET   — fetch the ticket with its full message thread.
 *   POST  — append a support reply (fromRider: false, authorName: 'Support').
 *           Optionally also update the ticket status in the same call.
 *   PATCH — update ticket status only.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { sendStaffMessagePush } from '@/server/rider-push';
import { prisma } from '@/server/db';
import { requireCapabilityApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { audit } from '@/server/audit';
import { serializeTicket } from '../_serializers';
import { clientIp } from '@/server/http/client-ip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_RIDER', 'RESOLVED', 'CLOSED'] as const;

async function loadTicket(id: string) {
  return prisma.riderSupportTicket.findUnique({
    where: { id },
    include: {
      rider: { include: { user: { select: { name: true, phone: true } } } },
      messages: { orderBy: { createdAt: 'asc' } },
    },
  });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const ticket = await loadTicket(id);
  if (!ticket) return new Response('Ticket not found', { status: 404 });
  return Response.json({ ticket: serializeTicket(ticket) });
}

const ReplyBody = z.object({
  body: z.string().min(1).max(4000),
  status: z.enum(TICKET_STATUSES).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const input = await parseJsonBody(req, ReplyBody);
  if (!input.ok) return input.response;
  const data = input.data;

  const existing = await prisma.riderSupportTicket.findUnique({ where: { id } });
  if (!existing) return new Response('Ticket not found', { status: 404 });

  await prisma.riderSupportMessage.create({
    data: {
      ticketId: id,
      fromRider: false,
      authorName: 'Support',
      body: data.body,
    },
  });

  // Touch updatedAt (and optionally move status) so the list re-sorts.
  await prisma.riderSupportTicket.update({
    where: { id },
    data: {
      updatedAt: new Date(),
      ...(data.status ? { status: data.status } : {}),
    },
  });

  await audit('rider.support.reply', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderSupportTicket',
    entityId: id,
    after: { reply: data.body.slice(0, 200), status: data.status ?? existing.status },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null,
  });

  void sendStaffMessagePush(existing.riderId, 'ticket');

  const ticket = await loadTicket(id);
  return Response.json({ ticket: serializeTicket(ticket) }, { status: 201 });
}

const PatchBody = z.object({ status: z.enum(TICKET_STATUSES) });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('riders:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const input = await parseJsonBody(req, PatchBody);
  if (!input.ok) return input.response;
  const data = input.data;

  const before = await prisma.riderSupportTicket.findUnique({ where: { id } });
  if (!before) return new Response('Ticket not found', { status: 404 });

  await prisma.riderSupportTicket.update({ where: { id }, data: { status: data.status } });

  await audit('rider.support.status', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'RiderSupportTicket',
    entityId: id,
    before: { status: before.status },
    after: { status: data.status },
    ipAddress: clientIp(req.headers) ?? null,
    userAgent: req.headers.get('user-agent') ?? null,
  });

  const ticket = await loadTicket(id);
  return Response.json({ ticket: serializeTicket(ticket) });
}
