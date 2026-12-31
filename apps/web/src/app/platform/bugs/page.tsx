import { requireSuperAdmin } from '@/server/tenancy';
import { BugsClient } from './bugs-client';
import { BugKeys } from './bug-keys';

export const metadata = { title: 'Platform · Bug reports' };
export const dynamic = 'force-dynamic';

export default async function BugsPage() {
  await requireSuperAdmin();
  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-[1400px]">
      <header>
        <h1 className="display text-3xl font-semibold">Bug reports</h1>
        <p className="text-sm text-muted-foreground mt-1">
          What people sent with &ldquo;Report a bug&rdquo; on the site and in the rider app. Reports are deleted after 180 days.
        </p>
      </header>
      <BugsClient />
      <BugKeys />
    </div>
  );
}
