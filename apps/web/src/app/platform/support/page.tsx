/**
 * Platform · Support tickets
 * Stats strip + filter chips + table with detail drawer for actions.
 */
import { prisma } from '@/server/db';
import { requireCapability } from '@/server/tenancy';
import { SUPPORT_TICKET_FIELDS } from '@/server/platform-rows';
import { LifeBuoy } from 'lucide-react';
import { SupportClient } from './support-client';

export const metadata = { title: 'Platform · Support' };
export const dynamic = 'force-dynamic';

export default async function PlatformSupportPage() {
  await requireCapability('ops:read');

  const [tickets, counts] = await Promise.all([
    prisma.supportTicket.findMany({
      select: SUPPORT_TICKET_FIELDS,
      orderBy: [{ status: 'asc' }, { priority: 'desc' }, { createdAt: 'desc' }],
      take: 500
    }),
    prisma.supportTicket.groupBy({ by: ['status'], _count: true })
  ]);

  const orders = await prisma.order.findMany({
    where: { id: { in: tickets.flatMap((t) => t.orderId ?? []) } },
    select: { id: true, code: true }
  });
  const codeOf = new Map(orders.map((o) => [o.id, o.code]));
  const rows = tickets.map((t) => ({ ...t, orderCode: codeOf.get(t.orderId ?? '') ?? null }));

  const stats = {
    OPEN: counts.find((c: any) => c.status === 'OPEN')?._count ?? 0,
    IN_PROGRESS: counts.find((c: any) => c.status === 'IN_PROGRESS')?._count ?? 0,
    RESOLVED: counts.find((c: any) => c.status === 'RESOLVED')?._count ?? 0,
    CLOSED: counts.find((c: any) => c.status === 'CLOSED')?._count ?? 0
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl space-y-6">
      <header>
        <h1 className="display text-3xl font-semibold flex items-center gap-2"><LifeBuoy className="size-7 text-primary" /> Support tickets</h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
          Customer, rider, and restaurant tickets. Set the priority, answer and resolve.
        </p>
      </header>

      <SupportClient initial={JSON.parse(JSON.stringify(rows))} stats={stats} />
    </div>
  );
}
