import { requireTenantAdmin } from '@/server/tenancy';
import { storefrontPage } from '@/server/storefront-page';
import { StorefrontEditor } from './storefront-editor';

export const metadata = { title: 'Admin · Storefront CMS' };
export const dynamic = 'force-dynamic';

export default async function StorefrontCmsPage() {
  const restaurant = await requireTenantAdmin();
  const { config, categories, slug, coverImageUrl } = await storefrontPage(restaurant);

  return (
    <div className="p-4 sm:p-6 max-w-5xl">
      <StorefrontEditor
        initialConfig={config}
        categories={categories}
        slug={slug}
        coverImageUrl={coverImageUrl}
      />
    </div>
  );
}
