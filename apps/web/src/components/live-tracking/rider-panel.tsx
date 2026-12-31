'use client';
/**
 * RiderPanel — 360px overlay that drops in over the live fleet map when an
 * operator clicks a rider pin. Fetches the rider's active order + last 50
 * GPS pings, shows the road time to the next stop and on to the customer, and
 * (for super-admins) exposes "call" and "reassign" buttons.
 *
 * The panel is intentionally *not* a separate route — it shares the map
 * canvas so the operator can keep watching pins move while drilling in.
 */

import { useEffect, useState } from 'react';
import { Bike, LocateFixed, Phone, X, MapPin, Package, ShieldAlert, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { kmText } from '@/lib/geo/map-math';
import type { Leg } from '@/lib/geo/fetch-leg';
import type { RiderRoute } from './use-rider-route';
import { formatAgo } from '@/lib/live-fleet';
import { ReassignModal } from './reassign-modal';

export interface RiderPanelRider {
  riderId: string;
  name: string;
  lat: number;
  lng: number;
  /** ISO time of the plotted GPS fix. */
  at?: string;
  /** ISO time the rider app was last heard from. */
  seenAt?: string;
  /** No contact for longer than the auto-offline window. */
  stale?: boolean;
  /** Current leg — the active-order card refetches when it changes. */
  status?: string;
  orderId?: string;
}

interface Props {
  rider: RiderPanelRider;
  /** When true, "Reassign" + ability to fetch via the platform endpoints is allowed. */
  isSuperAdmin: boolean;
  /** Road route of the current leg and the one after it; null while loading or with no stop to go to. */
  route: RiderRoute | null;
  /** The map keeps this rider in the middle. */
  following: boolean;
  onFollow: (next: boolean) => void;
  /** Whether trails are currently being shown on the map. */
  trailVisible: boolean;
  onToggleTrail: (next: boolean) => void;
  onClose: () => void;
  /** Called once `recent-pings` resolves so the parent map can render the polyline. */
  onPings?: (pings: { lat: number; lng: number; at: string }[]) => void;
}

interface ActiveOrder {
  id: string;
  status: string;
  orderId: string;
  order: {
    id: string;
    code: string;
    status: string;
    customer: { id: string; name: string | null; phone: string | null };
    address: { id: string; line1: string; line2: string | null; city: string; latitude: number | null; longitude: number | null } | null;
    branch: { id: string; name: string; latitude: number | null; longitude: number | null; line1: string; city: string; restaurant: { id: string; name: string } };
  };
  rider: {
    id: string;
    vehicleType: string;
    vehicleNumber: string | null;
    user: { name: string | null; phone: string | null };
  };
}

export function RiderPanel({ rider, isSuperAdmin, route, following, onFollow, trailVisible, onToggleTrail, onClose, onPings }: Props) {
  const [active, setActive] = useState<ActiveOrder | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [showReassign, setShowReassign] = useState(false);

  // Fetch active assignment whenever rider changes
  useEffect(() => {
    let cancelled = false;
    setActive(undefined);
    setError(null);
    fetch(`/api/platform/riders/${rider.riderId}/active-order`, { cache: 'no-store' })
      .then(async (r) => {
        // A restaurant admin loses sight of the rider the moment the job ends.
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(`status ${r.status}`);
        return r.json();
      })
      .then((data) => { if (!cancelled) setActive(data); })
      .catch((e) => { if (!cancelled) setError(String(e.message ?? e)); });
    return () => { cancelled = true; };
    // Refetch when the rider's leg or order changes (accepted → picked up →
    // delivered), not only when a different rider is selected.
  }, [rider.riderId, rider.status, rider.orderId]);

  // Fetch trail pings
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/platform/riders/${rider.riderId}/recent-pings?limit=50`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: any[]) => {
        if (cancelled) return;
        const pings = rows.map((p) => ({ lat: p.lat, lng: p.lng, at: p.createdAt }));
        onPings?.(pings);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // onPings intentionally not a dep — parent passes a fresh fn each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rider.riderId, rider.status, rider.orderId]);

  const phone = active?.rider.user.phone;
  const initials = (rider.name ?? '').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'R';

  return (
    <div className="absolute inset-x-0 bottom-0 z-[500] flex max-h-[55%] flex-col border-t bg-card shadow-2xl animate-slide-up sm:left-auto sm:top-0 sm:max-h-none sm:w-[360px] sm:border-l sm:border-t-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 p-4 border-b">
        <div className="flex items-center gap-3 min-w-0">
          <div className="grid size-11 place-items-center rounded-full bg-success/15 text-success font-semibold shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="font-semibold truncate flex items-center gap-2">
              {rider.name}
              <span
                className={`inline-block size-2 rounded-full ${rider.stale ? 'bg-muted-foreground' : 'bg-success'}`}
                title={rider.stale ? 'Signal lost' : 'Online'}
              />
            </div>
            <LastFix at={rider.at} seenAt={rider.seenAt} stale={rider.stale} />
            {active && (
              <div className="text-xs text-muted-foreground truncate">
                {active.rider.vehicleType}{active.rider.vehicleNumber ? ` · ${active.rider.vehicleNumber}` : ''}
              </div>
            )}
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close panel">
          <X className="size-4" />
        </Button>
      </div>

      {/* Follow + times */}
      <div className="space-y-2 border-b px-4 py-2.5">
        {route && (
          <div className="text-sm" aria-live="polite">
            <LegLine leg={route.next} to={rider.status === 'PICKED_UP' ? 'to the customer' : 'to the restaurant'} />
            {route.onward && <LegLine leg={route.onward} to="then to the customer" />}
          </div>
        )}
        <Button type="button" variant={following ? 'default' : 'outline'} className="h-11 w-full" aria-pressed={following} onClick={() => onFollow(!following)}>
          <LocateFixed aria-hidden className="size-4" /> {following ? 'Following on the map' : 'Follow on the map'}
        </Button>
      </div>

      {/* Trail toggle */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <label htmlFor="trail-toggle" className="text-xs font-medium flex items-center gap-2">
          <ListChecks className="size-3.5" /> Show breadcrumb trail
        </label>
        <Switch id="trail-toggle" checked={trailVisible} onCheckedChange={onToggleTrail} />
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
        {active === undefined && <div className="text-xs text-muted-foreground">Loading active order…</div>}
        {error && <div className="text-xs text-destructive">Couldn't load active order: {error}</div>}

        {active === null && (
          <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            <Bike className="size-5 mx-auto mb-2 opacity-60" />
            This rider is idle. No active assignment.
          </div>
        )}

        {active && (
          <>
            {/* Order summary */}
            <div className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-mono text-xs text-muted-foreground">{active.order.code}</div>
                <Badge variant="outline" className="text-[10px]">{active.status.replace('_', ' ')}</Badge>
              </div>
              <div className="font-medium flex items-center gap-1.5">
                <Package className="size-3.5 text-muted-foreground" />
                {active.order.branch.restaurant.name}
              </div>
              <div className="text-xs text-muted-foreground">
                Pickup · {active.order.branch.name}, {active.order.branch.city}
              </div>
              {active.order.address && (
                <div className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <MapPin className="size-3.5 mt-0.5 shrink-0" />
                  <span>Drop · {active.order.address.line1}{active.order.address.line2 ? `, ${active.order.address.line2}` : ''}, {active.order.address.city}</span>
                </div>
              )}
            </div>

            {/* Customer */}
            <div className="rounded-lg border p-3 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Customer</div>
              <div className="font-medium text-sm">{active.order.customer.name ?? 'Customer'}</div>
              {active.order.customer.phone && (
                <a href={`tel:${active.order.customer.phone}`} className="text-xs text-primary inline-flex items-center gap-1.5 hover:underline">
                  <Phone className="size-3" /> {active.order.customer.phone}
                </a>
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer actions */}
      <div className="border-t p-3 space-y-2">
        {phone && (
          <a href={`tel:${phone}`} className="block">
            <Button variant="outline" className="w-full justify-center gap-2">
              <Phone className="size-3.5" /> Call rider {phone}
            </Button>
          </a>
        )}
        {isSuperAdmin && active && (
          <Button
            variant="default"
            className="w-full justify-center gap-2"
            onClick={() => {
              // The dialog opens outside the map, so full screen would hide it.
              if (document.fullscreenElement) void document.exitFullscreen();
              setShowReassign(true);
            }}
          >
            <ShieldAlert className="size-3.5" /> Reassign order
          </Button>
        )}
      </div>

      {showReassign && active && (
        <ReassignModal
          orderId={active.orderId}
          currentRiderId={rider.riderId}
          onClose={(reassigned) => {
            setShowReassign(false);
            if (reassigned) onClose();
          }}
        />
      )}
    </div>
  );
}

function LegLine({ leg, to }: { leg: Leg; to: string }) {
  return (
    <div>
      <span className="text-lg font-bold">{Math.max(1, Math.round(leg.min))} min</span>
      <span className="text-muted-foreground"> {to} · {kmText(leg.km)}{leg.estimate && ' · estimate, straight line'}</span>
    </div>
  );
}

/** "GPS fix 12s ago" — ticks every second so the age is always honest. */
function LastFix({ at, seenAt, stale }: { at?: string; seenAt?: string; stale?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  if (!at) return null;
  return (
    <div className={`text-[11px] ${stale ? 'text-warning' : 'text-muted-foreground'}`} aria-live="polite">
      {stale ? `Signal lost · last heard ${formatAgo(seenAt ?? at, now)}` : `GPS fix ${formatAgo(at, now)}`}
    </div>
  );
}
