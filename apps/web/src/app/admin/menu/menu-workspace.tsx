import Link from 'next/link';
import { requireTenantAdmin } from '@/server/tenancy';
import { MenuManager } from './menu-manager';
import { NoBranchNotice } from '../no-branch-notice';
import { cn } from '@/lib/utils';
import { loadMenuWorkspace } from '@/server/menu-workspace';

/**
 * MenuWorkspace — the full menu management surface (menu tools +
 * category & item editor with scheduling and variants/modifiers) for the
 * active restaurant: the branch asked for, or else its first one.
 *
 * Extracted so it is the SINGLE source of truth shared by both the canonical
 * `/admin/menu` page and the Storefront CMS hub's Menu tab — no duplicated
 * fetch logic, no divergence.
 */
export async function MenuWorkspace({ branchId }: { branchId?: string }) {
  const restaurant = await requireTenantAdmin();
  const workspace = await loadMenuWorkspace(restaurant.id, branchId);
  if (!workspace.branch) return <NoBranchNotice />;
  const { branches, branch, categories, items, master, lockedIds } = workspace;

  return (
    <>
      {branches.length > 1 && (
        <nav aria-label="Branch" className="mb-4 flex gap-2 overflow-x-auto pb-1">
          {branches.map((b) => (
            <Link key={b.id} href={`?branch=${b.id}`} aria-current={b.id === branch.id ? 'page' : undefined}
              className={cn('shrink-0 rounded-full border px-3 py-1.5 text-sm', b.id === branch.id ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent')}>{b.name}</Link>
          ))}
        </nav>
      )}
      {master.on && (
        <div className="mb-4 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          <b>POS: Novaryq.</b> Your menu is managed in Novaryq: names, prices and availability of the {lockedIds.length} linked items sync here automatically.
          You can still edit photos, descriptions, sizes and add-ons, and Flavrly-only items.{' '}
          <Link href="/admin/integrations" className="text-primary underline">POS integration</Link>
          {master.manageUrl && <> · <a href={master.manageUrl} target="_blank" rel="noreferrer noopener" className="text-primary underline">Manage in Novaryq</a></>}
        </div>
      )}
      <MenuManager
        key={branch.id}
        branchId={branch.id}
        categories={JSON.parse(JSON.stringify(categories))}
        items={JSON.parse(JSON.stringify(items))}
        novaryq={master.on ? { lockedIds, manageUrl: master.manageUrl, allowPriceOverride: master.allowPriceOverride } : undefined}
      />
    </>
  );
}
