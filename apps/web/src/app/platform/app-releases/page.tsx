/**
 * /platform/app-releases — publish and manage builds of the rider app and, with ?app=admin or ?app=kitchen, the staff apps (SUPER_ADMIN).
 * Upload an APK (private storage, server-side SHA-256) or register an external
 * link, activate, deactivate and roll back. Riders get the active stable
 * Android build from /download/rider-app; the app checks /api/app/rider/latest.
 */
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { requireSuperAdmin } from '@/server/tenancy';
import { prisma } from '@/server/db';
import { ADMIN_APP, KITCHEN_APP, RIDER_APP, releaseApp, toAdminDtos } from '@/server/app-releases';
import { AppReleasesClient } from './app-releases-client';

export const metadata = { title: 'Platform · App releases' };
export const dynamic = 'force-dynamic';

export default async function AppReleasesPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  await requireSuperAdmin();
  const app = releaseApp((await searchParams).app);
  const rows = await prisma.appRelease.findMany({
    where: { app },
    orderBy: [{ platform: 'asc' }, { channel: 'asc' }, { versionCode: 'desc' }],
    take: 200,
  });
  return (
    <div className="max-w-7xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="display text-3xl font-semibold">App releases</h1>
        <nav className="mt-3 flex gap-2">
          <Button asChild size="sm" variant={app === RIDER_APP ? 'default' : 'outline'}><Link href="/platform/app-releases" aria-current={app === RIDER_APP ? 'page' : undefined}>Rider app</Link></Button>
          <Button asChild size="sm" variant={app === ADMIN_APP ? 'default' : 'outline'}><Link href="/platform/app-releases?app=admin" aria-current={app === ADMIN_APP ? 'page' : undefined}>Admin app</Link></Button>
          <Button asChild size="sm" variant={app === KITCHEN_APP ? 'default' : 'outline'}><Link href="/platform/app-releases?app=kitchen" aria-current={app === KITCHEN_APP ? 'page' : undefined}>Kitchen app</Link></Button>
        </nav>
        {app === ADMIN_APP ? (
          <p className="mt-3 max-w-3xl text-sm text-muted-foreground">
            The Flavrly Admin app for restaurant admins and the Flavrly team. Signed-in staff download the active stable Android release from{' '}
            <Link href="/download/admin-app" className="underline">the download page</Link>. The installed app offers it as an update.
          </p>
        ) : app === KITCHEN_APP ? (
          <p className="mt-3 max-w-3xl text-sm text-muted-foreground">
            The Flavrly Kitchen app for kitchen tablets. Signed-in staff download the active stable Android release from{' '}
            <Link href="/download/kitchen-app" className="underline">the download page</Link>. The installed app offers it as an update.
          </p>
        ) : <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Publish a new Flavrly Rider build. The active <strong>stable Android</strong> release is what riders download from{' '}
          <code className="rounded bg-muted px-1">/download/rider-app</code> (rider-app page, rider portal, help center), and what the
          installed app compares itself against to show “Update available” / “Update required”.
        </p>}
      </header>
      <AppReleasesClient key={app} app={app} initial={await toAdminDtos(rows)} />
    </div>
  );
}
