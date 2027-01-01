/**
 * PATCH /api/platform/support/[id]
 * Update status, priority, assignment, or resolution. Marking RESOLVED
 * stamps resolvedAt so we can report time-to-resolve.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { requireCapabilityApi } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { SUPPORT_TICKET_FIELDS } from '@/server/platform-rows';
import { audit } from '@/server/audit';
import { TicketStatus, TicketPriority } from '@prisma/client';
import { clientIp } from '@/server/http/client-ip';

const Body = z.object({
  status: z.nativeEnum(TicketStatus).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  resolution: z.string().max(2000).nullable().optional()
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireCapabilityApi('ops:write');
  if (gate instanceof Response) return gate;
  const session = await auth();
  const { id } = await params;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const body = input.data;

  const before = await prisma.supportTicket.findUnique({
    where: { id },
    select: { id: true, status: true, priority: true, assignedTo: true, resolution: true }
  });
  if (!before) return new Response('Not found', { status: 404 });

  const data: any = { ...body };
  if (body.status === TicketStatus.RESOLVED || body.status === TicketStatus.CLOSED) {
    data.resolvedAt = new Date();
  } else if (body.status) {
    data.resolvedAt = null; // reopened
  }

  const ticket = await prisma.supportTicket.update({ where: { id }, data, select: SUPPORT_TICKET_FIELDS });

  const ip = clientIp(req.headers);
  await audit('support.ticket.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    entityType: 'SupportTicket',
    entityId: id,
    before,
    after: {
      status: ticket.status,
      priority: ticket.priority,
      assignedTo: ticket.assignedTo,
      resolution: ticket.resolution
    },
    ipAddress: ip
  }).catch(() => {});

  return Response.json({ ticket });
}
