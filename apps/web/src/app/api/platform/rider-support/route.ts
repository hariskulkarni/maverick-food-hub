/**
 * GET /api/platform/rider-support — list rider support tickets with message
 * counts + last activity. Super-admin only. Filter by ?status, ?category.
 * Pass ?ticket=<id> to fetch one ticket with its full message thread.
 */
import { NextRequest } from 'next/server';
import { RiderTicketCategory, RiderTicketStatus } from '@prisma/client';
import { enumParam } from '@/server/http/validate';
import { requireCapabilityApi } from '@/server/api-auth';
import { prisma } from '@/server/db';
import { serializeTicket } from './_serializers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const sp = req.nextUrl.searchParams;
  const status = enumParam(RiderTicketStatus, sp.get('status'));
  const category = enumParam(RiderTicketCategory, sp.get('category'));
  const ticketId = sp.get('ticket') || undefined;

  // Single-ticket detail with full thread.
  if (ticketId) {
    const ticket = await prisma.riderSupportTicket.findUnique({
      where: { id: ticketId },
      include: {
        rider: { include: { user: { select: { name: true, phone: true } } } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!ticket) return new Response('Ticket not found', { status: 404 });
    return Response.json({ ticket: serializeTicket(ticket) });
  }

  const where: any = {};
  if (status) where.status = status;
  if (category) where.category = category;

  const tickets = await prisma.riderSupportTicket.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    include: {
      rider: { include: { user: { select: { name: true, phone: true } } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      _count: { select: { messages: true } },
    },
    take: 500,
  });

  return Response.json({ tickets: tickets.map(serializeTicket) });
}
