import { requireTenantAdmin } from '@/server/tenancy';
import { loadTables } from '@/server/guest-pages';
import { TablesClient } from './tables-client';
import { NoBranchNotice } from '../no-branch-notice';

export const metadata = { title: 'Admin · Tables' };
export const dynamic = 'force-dynamic';

export default async function TablesPage() {
  const restaurant = await requireTenantAdmin();
  const { dineInEnabled, branches, tables } = await loadTables(restaurant);
  if (!branches.length) return <NoBranchNotice />;

  return (
    <TablesClient
      dineInEnabled={dineInEnabled}
      branches={branches}
      initialTables={JSON.parse(JSON.stringify(tables))}
    />
  );
}
