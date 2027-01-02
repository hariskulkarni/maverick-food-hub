import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { discoveryPickers } from '@/server/content-pickers';
import { getDiscoveryConfig } from '@/server/discovery-cms';
import { DiscoveryCmsEditor } from './discovery-cms-editor';
import { can } from '@/server/permissions';

export const metadata = { title: 'Platform · Discovery CMS' };
export const dynamic = 'force-dynamic';

/**
 * Super-admin CMS for the public discovery page (`/restaurants`). Granular,
 * section-by-section control of the carousel, Top offers strip, "What's on your
 * mind" tiles, "Restaurants near you" header + featured pins, the site footer,
 * and SEO. Persists to SiteContent[key=discovery] via /api/platform/discovery-cms.
 */
export default async function DiscoveryCmsPage() {
  const session = await auth();
  if (!session?.user || !can(session.user.role, 'cms:read')) {
    redirect('/login?next=/platform/discovery-cms&mode=admin');
  }

  const [config, { offers, restaurants }] = await Promise.all([getDiscoveryConfig(), discoveryPickers()]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl">
      <header className="mb-6">
        <h1 className="display text-3xl font-semibold">Discovery CMS</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Control every section of the public discovery page (<code>/restaurants</code>) — carousel,
          offers, categories, the restaurants header, footer and SEO. Changes go live immediately.
        </p>
      </header>
      <DiscoveryCmsEditor
        initial={config}
        offers={offers}
        restaurants={restaurants}
      />
    </div>
  );
}
