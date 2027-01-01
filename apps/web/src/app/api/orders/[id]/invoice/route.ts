/** GET /api/orders/[id]/invoice — the customer's own bill as a PDF. Someone else's order is a 404. */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { invoicePdf } from '@/server/exports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return new Response('Unauthorized', { status: 401 });
  const order = await prisma.order.findUnique({ where: { id }, select: { code: true, customerId: true } });
  if (!order || order.customerId !== session.user.id) return new Response('Not found', { status: 404 });
  const pdf = await invoicePdf(id);
  if (!pdf) return new Response('This order was not paid, so there is no bill.', { status: 409 });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="flavrly-invoice-${order.code}.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  });
}
