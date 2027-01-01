'use client';
/** The riders on the live map as a list: the same choice as clicking a pin, for the keyboard and a screen reader too. */
import type { Leg } from '@/lib/geo/fetch-leg';
import { kmText } from '@/lib/geo/map-math';
import { formatAgo, type FleetRider } from '@/lib/live-fleet';
import type { RiderRoute } from './use-rider-route';
import { deviceReason, SIGNAL_LABEL, signalState, type RiderSort, type SignalState } from '@/lib/rider-device';

const WORK_LABEL: Record<string, string> = {
  IDLE: 'Idle', PENDING: 'Offer not accepted yet', ACCEPTED: 'Awaiting pickup', PICKED_UP: 'On delivery',
};
export const SIGNAL_DOT: Record<SignalState, string> = {
  live: 'bg-success', late: 'bg-warning', lost: 'bg-destructive', off_duty: 'bg-muted-foreground',
};

export function LegLine({ leg, to, big = false }: { leg: Leg; to: string; big?: boolean }) {
  return (
    <span className="block">
      <span className={big ? 'text-lg font-bold' : 'font-medium text-foreground'}>{Math.max(1, Math.round(leg.min))} min</span>
      <span className="text-muted-foreground"> {to} · {kmText(leg.km)}{leg.estimate && ' · estimate, straight line'}</span>
    </span>
  );
}

export function RiderList({ riders, routes, sort, onSort, selectedId, onSelect, showDevice, now, height }: {
  /** Already sorted (lib/rider-device.ts sortRiders). */
  riders: FleetRider[];
  /** Road routes by rider, for those on a delivery. */
  routes: Record<string, RiderRoute | null>;
  sort: RiderSort;
  onSort: (sort: RiderSort) => void;
  selectedId: string | null;
  onSelect: (riderId: string) => void;
  /** Platform staff: the reason from the phone status. */
  showDevice: boolean;
  now: number;
  height: string;
}) {
  return (
    <section aria-label="Riders on the map" className="flex max-h-80 min-w-0 flex-col rounded-xl border bg-card lg:max-h-[var(--list-height)]" style={{ '--list-height': height } as React.CSSProperties}>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
        <h3 className="text-sm font-medium">Riders ({riders.length})</h3>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Sort
          <select value={sort} onChange={(e) => onSort(e.target.value as RiderSort)} className="h-11 rounded-md border bg-card px-2 text-foreground">
            <option value="help">Needs help first</option>
            <option value="work">By work</option>
            <option value="name">By name</option>
          </select>
        </label>
      </div>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
        {riders.map((r) => {
          const state = signalState(r.seenAt ?? r.at, now);
          const route = routes[r.riderId];
          const reason = showDevice ? deviceReason(r.device, state) : null;
          return (
            <li key={r.riderId}>
              <button
                type="button"
                aria-pressed={r.riderId === selectedId}
                onClick={() => onSelect(r.riderId)}
                className={`block min-h-11 w-full px-3 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${r.riderId === selectedId ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span aria-hidden className={`size-2 shrink-0 rounded-full ${SIGNAL_DOT[state]}`} />
                  <span className="truncate" translate="no">{r.name ?? 'Rider'}</span>
                </span>
                <span className="block text-muted-foreground"><span>{SIGNAL_LABEL[state]}</span>{' · '}<span>{WORK_LABEL[r.status ?? 'IDLE']}</span></span>
                <span className="block text-muted-foreground"><span>Contact {formatAgo(r.seenAt ?? r.at, now)}</span>{' · '}<span>GPS {formatAgo(r.at, now)}</span></span>
                {route && <LegLine leg={route.next} to={r.status === 'PICKED_UP' ? 'to the customer' : 'to the restaurant'} />}
                {route?.onward && <LegLine leg={route.onward} to="then to the customer" />}
                {reason && <span className="block font-medium text-foreground">{reason.text}</span>}
              </button>
            </li>
          );
        })}
        {riders.length === 0 && <li className="p-4 text-center text-xs text-muted-foreground">No riders to show.</li>}
      </ul>
    </section>
  );
}
