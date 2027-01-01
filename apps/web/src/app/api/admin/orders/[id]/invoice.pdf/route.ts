import { NextRequest } from 'next/server';
import { invoicePdf } from '@/server/exports';
import { prisma } from '@/server/db';
import { forbidden } from '@/server/api-auth';
import { requireOwnedOrder } from '../../_helpers';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + tenant ownership before emitting the invoice.
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  if (scope.role === 'KITCHEN') return forbidden('Only a restaurant admin can open invoices.');
  const buf = await invoicePdf(id);
  if (!buf) return new Response('This order was not paid, so there is no bill.', { status: 409 });
  const order = await prisma.order.findUnique({ where: { id }, select: { code: true } });
  return new Response(new Uint8Array(buf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="flavrly-invoice-${order?.code ?? id}.pdf"` } });
}
