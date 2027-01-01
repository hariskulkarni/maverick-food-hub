import Link from 'next/link';
import { prisma } from '@/server/db';
import { branchState, type BranchState } from '@/server/branch-status';
import { STAFF_BRANCH_ORDER } from '@/server/branch-pause';
import { Card, CardContent } from '@/components/ui/card';

const TONE: Record<BranchState['state'], string> = {
  open: 'bg-success/10 text-success',
  paused: 'bg-destructive/10 text-destructive',
  closed: 'bg-warning/10 text-warning',
  off: 'bg-destructive/10 text-destructive',
};

/** Whether each branch is really taking orders right now. */
export async function BranchStatusCard({ restaurantId }: { restaurantId: string }) {
  const branches = await prisma.branch.findMany({
    where: { restaurantId },
    orderBy: STAFF_BRANCH_ORDER,
    select: { id: true, name: true, isActive: true, hours: { select: { dayOfWeek: true, openMin: true, closeMin: true } } },
  });
  const rows = await Promise.all(branches.map(async (b) => ({ ...b, now: await branchState(b) })));
  return (
    <Card><CardContent className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Taking orders now?</h3>
        <Link href="/admin/orders" className="text-sm text-primary hover:underline">Pause or resume</Link>
      </div>
      <ul className="mt-2 divide-y text-sm">
        {rows.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="font-medium" translate="no">{b.name}</span>
            <span className={`rounded-full px-3 py-1 text-xs font-medium ${TONE[b.now.state]}`}>{b.now.label}</span>
          </li>
        ))}
      </ul>
    </CardContent></Card>
  );
}
