import { requireCapability } from '@/server/tenancy';
import { loadShiftsPage } from '@/server/fleet-pages';
import { Card, CardContent } from '@/components/ui/card';
import { CalendarClock, CalendarCheck, CalendarX, Clock } from 'lucide-react';
import { RiderShiftsClient } from './rider-shifts-client';

export const metadata = { title: 'Platform · Rider Shifts' };
export const dynamic = 'force-dynamic';

export default async function PlatformRiderShiftsPage() {
  const { user } = await requireCapability('riders:read');

  const { shifts, counts } = await loadShiftsPage();

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Rider shifts</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Booked, active, and past shifts across all riders. Filter by date and status.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-4">
        <Stat icon={CalendarClock} label="Upcoming / active" value={String(counts.upcoming)} tone="primary" />
        <Stat icon={CalendarCheck} label="Completed" value={String(counts.completed)} tone="success" />
        <Stat icon={CalendarX} label="Missed" value={String(counts.missed)} tone="destructive" />
        <Stat icon={Clock} label="Total shifts" value={String(shifts.length)} tone="muted" />
      </div>

      <RiderShiftsClient canSweep={user.role === 'SUPER_ADMIN'} initial={JSON.parse(JSON.stringify(shifts))} />
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: any;
  label: string;
  value: string;
  tone: 'primary' | 'success' | 'warning' | 'destructive' | 'muted';
}) {
  const cls = {
    primary: 'bg-primary/10 text-primary',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
    muted: 'bg-muted text-muted-foreground',
  }[tone];
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`grid size-10 place-items-center rounded-lg shrink-0 ${cls}`}>
          <Icon className="size-5" />
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
          <div className="font-bold text-lg leading-tight">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}
