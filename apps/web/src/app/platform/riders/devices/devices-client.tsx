'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DeviceFacts, ReasonLine } from '@/components/live-tracking/device-status';
import { SIGNAL_DOT } from '@/components/live-tracking/rider-list';
import { formatAgo } from '@/lib/live-fleet';
import { batteryLevel, SIGNAL_LABEL } from '@/lib/rider-device';
import type { DeviceRow } from '@/server/rider-insights/devices';

const FILTERS: { id: string; label: string; match: (r: DeviceRow) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'help', label: 'Needs help', match: (r) => r.reason !== null },
  { id: 'duty', label: 'On duty', match: (r) => r.state !== 'off_duty' },
  { id: 'quiet', label: 'Signal late or lost', match: (r) => r.state === 'late' || r.state === 'lost' },
  { id: 'battery', label: 'Low battery', match: (r) => r.state !== 'off_duty' && !!r.device && batteryLevel(r.device) !== 'ok' },
  { id: 'app', label: 'Old app', match: (r) => !!r.device?.outdated },
];

export function DevicesClient({ rows, now: loadedAt }: { rows: DeviceRow[]; now: number }) {
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(loadedAt);
  useEffect(() => {
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 5_000);
    const reload = setInterval(() => { if (!document.hidden) router.refresh(); }, 60_000);
    return () => { clearInterval(clock); clearInterval(reload); };
  }, [router]);

  const q = search.trim().toLowerCase();
  const shown = rows.filter((r) => FILTERS.find((f) => f.id === filter)!.match(r) && (!q || `${r.name} ${r.phone ?? ''}`.toLowerCase().includes(q)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-11 rounded-full border px-3 text-xs font-medium ${filter === f.id ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent'}`}
          >
            {f.label} ({rows.filter(f.match).length})
          </button>
        ))}
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" aria-label="Search riders" className="h-11 w-full sm:w-56" />
        <Button variant="outline" className="h-11" onClick={() => router.refresh()}><RefreshCw /> Refresh</Button>
        <Button asChild variant="outline" className="h-11"><a href="/api/platform/riders/devices/export" download><Download /> CSV</a></Button>
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => (
          <li key={r.riderId} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold"><span translate="no">{r.name}</span>{r.isTest && <span className="ml-1 text-xs font-normal text-muted-foreground">Test account</span>}</div>
                {r.phone && <a href={`tel:${r.phone}`} className="inline-flex min-h-11 items-center font-mono text-xs text-primary hover:underline">{r.phone}</a>}
              </div>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium"><span aria-hidden className={`size-2 rounded-full ${SIGNAL_DOT[r.state]}`} /><span>{SIGNAL_LABEL[r.state]}</span></span>
            </div>
            {r.autoOffline && <p className="text-xs text-warning">Set offline because the app went silent</p>}
            {r.reason && <ReasonLine reason={r.reason} />}
            <p className="text-xs text-muted-foreground">
              <span>{r.seenAt ? `Last contact ${formatAgo(r.seenAt, now)}` : 'No contact yet'}</span>{' · '}
              <span>{r.fixAt ? `GPS fix ${formatAgo(r.fixAt, now)}` : 'No GPS fix yet'}</span>
            </p>
            {r.device ? <DeviceFacts device={r.device} now={now} /> : <p className="text-xs text-muted-foreground">The app has not sent a phone status yet.</p>}
            <Link href={`/platform/riders/${r.riderId}/insights`} className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline">Open route and phone history</Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No riders to show.</p>}
    </div>
  );
}
