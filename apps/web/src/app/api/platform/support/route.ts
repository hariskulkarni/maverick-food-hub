/**
 * GET /api/platform/support
 * Super-admin queue. Filters: status, priority, type, search.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { requireCapabilityApi } from '@/server/api-auth';
import { SUPPORT_TICKET_FIELDS } from '@/server/platform-rows';
import { enumParam } from '@/server/http/validate';
import { Prisma, TicketStatus, TicketPriority, TicketType } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const url = new URL(req.url);
  const status = enumParam(TicketStatus, url.searchParams.get('status'));
  const priority = enumParam(TicketPriority, url.searchParams.get('priority'));
  const type = enumParam(TicketType, url.searchParams.get('type'));
  const search = url.searchParams.get('search')?.trim();

  const where: Prisma.SupportTicketWhereInput = {};
  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (type) where.type = type;
  if (search) {
    where.OR = [
      { message: { contains: search, mode: 'insensitive' } },
      { resolution: { contains: search, mode: 'insensitive' } },
      { id: { contains: search } },
      { orderId: { contains: search } }
    ];
  }

  const tickets = await prisma.supportTicket.findMany({
    where,
    select: SUPPORT_TICKET_FIELDS,
    orderBy: [{ status: 'asc' }, { priority: 'desc' }, { createdAt: 'desc' }],
    take: 500
  });
  return Response.json({ tickets });
}
