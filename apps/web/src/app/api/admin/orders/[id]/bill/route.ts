import { NextRequest } from 'next/server';
import { ticketQuery } from '@/lib/printers';
import { billHtml } from '@/server/exports';
import { forbidden } from '@/server/api-auth';
import { requireOwnedOrder } from '../../_helpers';

/** The bill as a receipt, for a saved printer. Same rules as invoice.pdf. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await requireOwnedOrder(id);
  if ('error' in scope) return scope.error;
  if (scope.role === 'KITCHEN') return forbidden('Only a restaurant admin can open invoices.');
  const { print, paper = '80', copies = 1 } = ticketQuery(req.nextUrl.searchParams);
  const html = await billHtml(id, paper, copies, print);
  if (!html) return new Response('This order was not paid, so there is no bill.', { status: 409 });
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
