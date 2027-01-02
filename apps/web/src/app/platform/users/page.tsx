import { loadPlatformUsers } from '@/server/platform-users';
import { requireSuperAdmin } from '@/server/tenancy';
import { takeParam } from '@/lib/load-older';
import { UsersExplorer } from './explorer';
import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';
import { Users, UserCog, Bike, ChefHat, ShoppingBag, FlaskConical } from 'lucide-react';

export const metadata = { title: 'Platform · Users' };
export const dynamic = 'force-dynamic';

export default async function PlatformUsersPage({ searchParams }: { searchParams: Promise<{ role?: string; q?: string; period?: string; state?: string; take?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const role = (sp.role || '').toUpperCase();
  const q = sp.q ?? '';
  const period = sp.period ?? 'all';

  const state = sp.state === 'suspended' || sp.state === 'deleted' ? sp.state : '';
  const { users, matching, total, byRole } = await loadPlatformUsers({ role, q, period, state, take: takeParam(sp.take, 300) });

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="display text-3xl font-semibold">Users</h1>
          <p className="text-sm text-muted-foreground mt-1">Everyone on the platform — customers, restaurant staff, riders, and admins.</p>
        </div>
        <Link
          href="/platform/users/test-accounts"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-muted"
        >
          <FlaskConical className="size-4" /> Test accounts
        </Link>
      </header>

      <div className="grid gap-4 md:grid-cols-5">
        <StatCard icon={Users}      label="Total people"  value={total}                color="primary" />
        <StatCard icon={ShoppingBag} label="Customers"    value={byRole.CUSTOMER ?? 0} color="success" />
        <StatCard icon={Bike}       label="Riders"        value={byRole.RIDER ?? 0}    color="warning" />
        <StatCard icon={ChefHat}    label="Restaurant staff" value={(byRole.ADMIN ?? 0) + (byRole.KITCHEN ?? 0)} color="primary" />
        <StatCard icon={UserCog}    label="Super admins"  value={byRole.SUPER_ADMIN ?? 0} color="destructive" />
      </div>

      <UsersExplorer
        initial={JSON.parse(JSON.stringify(users))}
        total={matching}
        filters={{ role, q, period, state }}
      />
    </div>
  );
}

function StatCard({ icon: Icon, label, value, color }: { icon: any; label: string; value: number; color: 'primary' | 'success' | 'warning' | 'destructive' }) {
  const cls = { primary: 'bg-primary/10 text-primary', success: 'bg-success/10 text-success', warning: 'bg-warning/10 text-warning', destructive: 'bg-destructive/10 text-destructive' }[color];
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`grid size-10 place-items-center rounded-lg shrink-0 ${cls}`}><Icon className="size-5" /></div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
          <div className="font-bold text-xl leading-tight">{value.toLocaleString('en-IN')}</div>
        </div>
      </CardContent>
    </Card>
  );
}
