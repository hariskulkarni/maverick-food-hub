import { Empty, Screen } from '@/components/ui';
import { BranchCard } from '@/components/orders/branch';
import type { BranchNow } from '@/lib/orders';
import { useLoad } from '@/lib/use-load';

export default function Branches() {
  const load = useLoad<{ branches: BranchNow[] }>('/api/app/admin/orders', { everyMs: 30_000, on: 'orders' });
  return (
    <Screen back title="Taking orders now?" load={load}>
      {load.data?.branches.length === 0 && <Empty icon="business-outline" title="No branch yet" />}
      {load.data?.branches.map((b) => <BranchCard key={b.id} branch={b} onChanged={load.reload} />)}
    </Screen>
  );
}
