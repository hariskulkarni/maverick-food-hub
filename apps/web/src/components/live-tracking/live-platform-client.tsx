'use client';
/**
 * Platform live-tracking client surface. Wraps <LiveRiderFleetMap/> with the
 * filter chip row + the live stat strip. Stat counts re-derive on every SSE
 * frame / poll (the fleet map calls back with the freshest positions) and on
 * a 5 s clock, so "signal lost" and ETAs age correctly between updates.
 * All counting lives in lib/live-fleet.ts (computeFleetStats).
 *
 * Filters:
 *   - Status: All / Idle / Awaiting pickup / On delivery / Signal lost
 *   - Branch: dropdown narrows to a single branch (server-page passes list)
 *   - Visible layers: 🍽️ branches, 🏠 customers, breadcrumb trails, delivery zones,
 *     last known places (platform staff)
 * The filters, layers and list order are remembered in this browser.
 */

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { StatChip } from '@/components/admin/stat-chip';
import { Bike, Truck, Activity, Timer, WifiOff } from 'lucide-react';
// Use the SSR-safe loader — Leaflet touches `window` at import time, which
// crashes /admin/live and /platform/live during server render.
import {
  LiveRiderFleetMap,
  type RiderPosition,
  type BranchPin,
  type ZonePin,
  type CustomerPin,
  type StatusFilter,
  type VisibleLayers
} from '@/components/live-rider-fleet-map-loader';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { deviceReason, type RiderSort } from '@/lib/rider-device';
import { computeFleetStats, formatAgo, withWaitingRiders, type WaitingOrder, type WaitingRider } from '@/lib/live-fleet';

interface Props {
  /** Server snapshot (server/live-fleet.ts): real fix times, leg + destination per rider. */
  initial: RiderPosition[];
  branches: BranchPin[];
  /** Active delivery zones of these branches (server/live-fleet.ts). */
  zones: ZonePin[];
  customers: CustomerPin[];
  /** Online riders with no GPS fix to plot yet (server/live-fleet.ts). */
  waiting?: WaitingRider[];
  /** Orders no rider has yet (server/waiting-orders.ts). */
  waitingOrders?: WaitingOrder[];
  /** Restaurant admins assign with the same dialog and routes as before. */
  canAssign?: boolean;
  isSuperAdmin?: boolean;
  channel?: string;
  /** Whether to render the branch dropdown. Hidden on the admin page since
   *  tenancy is implicit. */
  showBranchFilter?: boolean;
  /** Optional REST endpoint the fleet map polls (~4s) as a reliable backstop
   *  to the SSE stream — keeps every online rider's pin fresh even if an SSE
   *  frame is dropped. */
  pollUrl?: string;
  /** Server time of this render: the browser's first draw must use the same clock, or React error #418 follows. */
  renderedAt: number;
}

const STATUS_TABS: { id: StatusFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'IDLE', label: 'Idle' },
  { id: 'AWAITING_PICKUP', label: 'Awaiting pickup' },
  { id: 'ON_DELIVERY', label: 'On delivery' },
  { id: 'SIGNAL_LOST', label: 'Signal late or lost' }
];

interface View { status: StatusFilter; branchId: string; layers: VisibleLayers; sort: RiderSort }
const DEFAULT_VIEW: View = { status: 'ALL', branchId: '', layers: { branches: true, customers: false, trails: false }, sort: 'help' };

/** What was saved, with anything unknown or gone replaced by the default. */
export function readView(saved: string | null, branchIds: string[]): View {
  let v: Partial<View> | null = null;
  try { v = JSON.parse(saved ?? 'null'); } catch { /* not ours */ }
  if (!v || typeof v !== 'object') return DEFAULT_VIEW;
  const layers = Object.entries(v.layers && typeof v.layers === 'object' ? v.layers : {}).filter(([, on]) => typeof on === 'boolean');
  return {
    status: STATUS_TABS.find((t) => t.id === v.status)?.id ?? DEFAULT_VIEW.status,
    branchId: branchIds.includes(v.branchId ?? '') ? v.branchId! : '',
    layers: { ...DEFAULT_VIEW.layers, ...Object.fromEntries(layers) },
    sort: v.sort === 'name' || v.sort === 'work' ? v.sort : 'help',
  };
}

export function LivePlatformClient({ initial, branches, zones, customers: initialCustomers, waiting: initialWaiting = [], waitingOrders, canAssign, isSuperAdmin = true, channel = 'platform:riders', showBranchFilter = true, pollUrl, renderedAt }: Props) {
  const [view, setView] = useState(DEFAULT_VIEW);
  const { status, branchId, layers, sort } = view;
  const viewKey = isSuperAdmin ? 'live-map:platform' : 'live-map:restaurant';
  // After the first draw: the server does not know what this browser saved.
  useEffect(() => {
    try { setView(readView(window.localStorage.getItem(viewKey), branches.map((b) => b.id))); } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function change(patch: Partial<View>) {
    const next = { ...view, ...patch };
    setView(next);
    try { window.localStorage.setItem(viewKey, JSON.stringify(next)); } catch { /* private mode: kept for this visit */ }
  }
  const layer = (patch: Partial<VisibleLayers>) => change({ layers: { ...layers, ...patch } });
  const [positions, setPositions] = useState<RiderPosition[]>(initial);
  const [customers, setCustomers] = useState<CustomerPin[]>(initialCustomers);
  const [waiting, setWaiting] = useState<WaitingRider[]>(initialWaiting);
  // Clock for time-based stats ("signal lost", ETA) between data updates.
  const [now, setNow] = useState(renderedAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);

  // The waiting orders come with the page, so load it again now and then.
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, 30_000);
    return () => clearInterval(t);
  }, [router]);

  // Branch filter narrows pins (rider home base or destination) — for the demo
  // we simply scope `branches` shown on the map; rider scoping happens server-side
  // via the SSE channel scope.
  const filteredBranches = useMemo(
    () => (branchId ? branches.filter((b) => b.id === branchId) : branches),
    [branches, branchId]
  );

  const filteredZones = useMemo(() => (branchId ? zones.filter((z) => z.branchId === branchId) : zones), [zones, branchId]);

  const stats = useMemo(
    () => withWaitingRiders(computeFleetStats(positions, now), waiting, now),
    [positions, waiting, now]
  );

  return (
    <div className="space-y-4">
      {/* Stat strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatChip icon={Bike}     label="Online"           value={stats.online}                 tone="success" hint="App heard from in the last 2 min" />
        <StatChip icon={Activity} label="Awaiting pickup"  value={stats.headingToPickup}        tone="warning" hint="Heading to the restaurant, or offer not yet accepted" />
        <StatChip icon={Truck}    label="On delivery"      value={stats.onDelivery}             tone="primary" hint="Food picked up, heading to the customer" />
        <StatChip icon={WifiOff}  label="Signal late or lost"    value={stats.signalLost}             tone="muted"   hint="No contact from the rider app for over 2 min" />
        <StatChip icon={Timer}    label="Avg ETA"          value={stats.avgEta != null ? `${stats.avgEta} min` : '—'} tone="primary" hint="To the end of each rider's current leg" />
      </div>

      {waiting.length > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm" role="status">
          <div className="font-medium text-foreground">
            {waiting.length === 1 ? '1 rider is' : `${waiting.length} riders are`} online without a GPS location
          </div>
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {waiting.map((w) => (
              <li key={w.riderId}>
                <span className="font-medium text-foreground">{w.name ?? 'Rider'}</span>
                {' — '}
                {w.device && deviceReason(w.device, 'live')
                  ? deviceReason(w.device, 'live')!.text
                  : w.gpsEnabled === false
                  ? 'location is turned off on the phone'
                  : 'no location received yet (check the app has location permission)'}
                {' · last heard '}
                {formatAgo(w.seenAt, now)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Filter chips row */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2.5">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter riders by status">
          {/* A restaurant's map only ever holds riders with an order. */}
          {STATUS_TABS.filter((t) => isSuperAdmin || t.id !== 'IDLE').map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => change({ status: t.id })}
              aria-pressed={status === t.id}
              className={
                'min-h-11 rounded-full px-3 py-1 text-xs font-medium transition-colors ' +
                (status === t.id ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/70 text-muted-foreground')
              }
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="h-5 w-px bg-border mx-1" />
        {showBranchFilter && (
          <>
            <Select value={branchId || 'all'} onValueChange={(v) => change({ branchId: v === 'all' ? '' : v })}>
              <SelectTrigger className="h-8 w-[180px] text-xs">
                <SelectValue placeholder="All branches" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="h-5 w-px bg-border mx-1" />
          </>
        )}
        <LayerToggle
          label="🍽️ Branches"
          active={layers.branches}
          onChange={(branches) => layer({ branches })}
        />
        <LayerToggle
          label="🏠 Customers"
          active={layers.customers}
          onChange={(customers) => layer({ customers })}
        />
        <LayerToggle
          label="Trails"
          active={layers.trails}
          onChange={(trails) => layer({ trails })}
        />
        <LayerToggle
          label="Busy areas"
          active={Boolean(layers.heat)}
          onChange={(heat) => layer({ heat })}
        />
        {zones.length > 0 && (
          <LayerToggle
            label="Delivery zones"
            active={Boolean(layers.zones)}
            onChange={(zones) => layer({ zones })}
          />
        )}
        {isSuperAdmin && (
          <LayerToggle
            label="Last known places"
            active={Boolean(layers.lastKnown)}
            onChange={(lastKnown) => layer({ lastKnown })}
          />
        )}
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-3">
          <LiveRiderFleetMap
            channel={channel}
            initial={initial}
            height="640px"
            branches={filteredBranches}
            zones={filteredZones}
            customers={customers}
            statusFilter={status}
            visibleLayers={layers}
            sort={sort}
            onSort={(next) => change({ sort: next })}
            isSuperAdmin={isSuperAdmin}
            waitingOrders={waitingOrders}
            canAssign={canAssign}
            onOrdersChanged={router.refresh}
            pollUrl={pollUrl}
            onPositionsChange={setPositions}
            onCustomersChange={setCustomers}
            onWaitingChange={setWaiting}
          />
        </CardContent>
      </Card>
    </div>
  );
}


function LayerToggle({ label, active, onChange }: { label: string; active: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onChange(!active)}
      className={
        'min-h-11 rounded-full px-3 py-1 text-xs font-medium border transition-colors ' +
        (active
          ? 'bg-primary/10 text-primary border-primary/40'
          : 'bg-muted text-muted-foreground border-transparent hover:bg-muted/70')
      }
    >
      {label}
    </button>
  );
}
