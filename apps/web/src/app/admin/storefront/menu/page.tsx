import { MenuWorkspace } from '../../menu/menu-workspace';

export const metadata = { title: 'Admin · Storefront CMS · Menu' };
export const dynamic = 'force-dynamic';

export default async function CmsMenuTab({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { branch } = await searchParams;
  return (
    <div className="p-4 sm:p-6">
      <MenuWorkspace branchId={branch} />
    </div>
  );
}
