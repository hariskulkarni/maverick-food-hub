'use client';
/**
 * Live rider fleet map — listens to a rider-position SSE channel and renders
 * every active rider as a moving 🛵 pin with their name label.
 *
 *   channel="platform:riders"             →  super-admin firehose
 *   channel={`branch:${branchId}:riders`} →  restaurant ops view
 *
 * Rider rows are kept in a Map<riderId, FleetRider>. Every row carries the
 * real GPS-fix time (`at`) and the last time the app was heard from
 * (`seenAt`); riders silent for longer than the auto-offline window are drawn
 * grey ("signal lost") instead of looking live. With `pollUrl` the poll is the
 * authority on who is on the map and what leg they are on; SSE only moves
 * known pins forward in time.
 *
 * Interactive surface:
 *   - clicking a pin opens a 360px <RiderPanel/> over the map
 *   - branch + customer + trail + delivery-zone layers can be toggled on/off
 *   - status filter (idle / on-delivery / awaiting-pickup) hides pins
 *   - the road route of every rider on a delivery, to the next stop and the customer, with times (use-rider-route.ts)
 *   - "Follow" keeps the selected rider centered until the map is dragged
 *   - a searched place or a click on the map lists the riders who get there soonest
 *   - orders waiting for a rider: pins and a list, leading to the existing assign dialog
 *   - a sortable rider list beside the map, distance measuring, and keyboard shortcuts (SHORTCUTS)
 *   - platform staff also get GPS accuracy circles and the last known place of off-duty riders
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Ruler } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useSSE } from '@/hooks/use-sse';
import { RiderPanel } from '@/components/live-tracking/rider-panel';
import { SearchBox } from '@/components/map/search-box';
import { FoundPlacePanel } from '@/components/map/found-place-panel';
import { addBasemap, type Basemap } from '@/components/map/basemap';
import { MapControls, PillButton } from '@/components/map/controls';
import { MeasureTool } from '@/components/map/measure-tool';
import { StyleToggle } from '@/components/map/style-toggle';
import { zoneShape } from '@/components/map/zone-shape';
import { glideMarker } from '@/components/map/glide-marker';
import { RiderList } from '@/components/live-tracking/rider-list';
import { useRiderRoute, type RiderRoute } from '@/components/live-tracking/use-rider-route';
import { AssignRiderDialog } from '@/app/admin/orders/assign-rider-dialog';
import { Button } from '@/components/ui/button';
import type { LatLng, Place } from '@/lib/geo/place';
import { groupByCell, headingOf, readViewHash, remainingLine } from '@/lib/geo/map-math';
import type { ZoneOutline } from '@/lib/geo/zone-file';
import { formatAgo, isStale, mergePolled, mergeSse, type FleetRider, type LastKnownRider, type WaitingOrder, type WaitingRider } from '@/lib/live-fleet';
import { POOR_ACCURACY_M, SIGNAL_LABEL, signalState, sortRiders, type RiderSort, type SignalState } from '@/lib/rider-device';
import { t } from '@/i18n/t';
import { TestBadge } from '@/components/test-mode';

/** A rider pin. Workflow status / leg are derived server-side (lib/live-fleet.ts). */
export type RiderPosition = FleetRider;

/** Without a poll (restaurant view) a rider silent this long leaves the map. */
const NO_POLL_DROP_MS = 10 * 60 * 1000;

/** Pins are grouped when there are more riders than this and the map is zoomed out. */
const GROUP_ABOVE = 25;
const GROUP_BELOW_ZOOM = 15;
const GROUP_CELL_PX = 70;
/** They work while the focus is in the map or the rider list, so they never catch typing elsewhere on the page. */
const SHORTCUTS: [string, string][] = [
  ['N', 'Next rider'],
  ['P', 'Previous rider'],
  ['F', 'Follow the chosen rider'],
  ['0', 'Show everything'],
  ['M', 'Measure a distance'],
  ['+ −', 'Zoom (map in focus)'],
  ['← ↑ ↓ →', 'Move the map (map in focus)'],
  ['Esc', 'Close'],
];
const LAST_KNOWN_EVERY_MS = 60_000;
const NO_ORDERS: WaitingOrder[] = [];
const NO_ZONES: ZonePin[] = [];

export interface BranchPin {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

/** An active delivery zone with an area to draw. */
export interface ZonePin extends ZoneOutline {
  id: string;
  name: string;
  branchId: string;
}

export interface CustomerPin {
  id: string;
  name?: string;
  lat: number;
  lng: number;
}

export type StatusFilter = 'ALL' | 'IDLE' | 'ON_DELIVERY' | 'AWAITING_PICKUP' | 'SIGNAL_LOST';

export interface VisibleLayers {
  branches: boolean;
  customers: boolean;
  trails: boolean;
  /** Where the current orders are going, as overlapping spots. */
  heat?: boolean;
  zones?: boolean;
  /** Platform staff only: where off-duty riders were last. */
  lastKnown?: boolean;
}

interface Props {
  channel: string;
  /** initial set of rider positions to seed the map before SSE catches up */
  initial?: RiderPosition[];
  /** Optional map center; default to the average of initial positions or Guntur. */
  center?: { lat: number; lng: number };
  /** Map height in px or any CSS length. */
  height?: string;
  /** Branches to overlay when `visibleLayers.branches` is true. */
  branches?: BranchPin[];
  /** Delivery zones to draw when `visibleLayers.zones` is true. */
  zones?: ZonePin[];
  /** Customer drop points (typically the destination of in-flight orders). */
  customers?: CustomerPin[];
  /** Status filter; pins outside the active set are hidden. */
  statusFilter?: StatusFilter;
  /** Visible-layer toggles. Default: { branches: true, customers: false, trails: false }. */
  visibleLayers?: VisibleLayers;
  /** Order of the rider list. */
  sort?: RiderSort;
  onSort?: (sort: RiderSort) => void;
  /** Orders that no rider has yet. */
  waitingOrders?: WaitingOrder[];
  /** Whether this person may use the restaurant's assign dialog. Otherwise an order links to its page. */
  canAssign?: boolean;
  /** The assign dialog was closed, so the waiting orders may have changed. */
  onOrdersChanged?: () => void;
  /** Whether the user has super-admin powers (drives the panel's CTAs). */
  isSuperAdmin?: boolean;
  /** Optional REST endpoint returning `{ riders: [...] }`. When set, the map
   *  polls it (~4s) as a reliable backstop to the SSE stream so every online
   *  rider stays plotted with their freshest stored position even if an SSE
   *  frame never arrives. */
  pollUrl?: string;
  /** Fires whenever the live position map mutates. */
  onPositionsChange?: (positions: RiderPosition[]) => void;
  /** Fires with the drop pins from each poll (orders the fleet is working). */
  onCustomersChange?: (customers: CustomerPin[]) => void;
  /** Fires with online riders that have no GPS fix to plot (each poll). */
  onWaitingChange?: (waiting: WaitingRider[]) => void;
}

/** Leaflet writes icon and tooltip strings with innerHTML, so every name goes through this. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function riderIcon(name: string | undefined, selected: boolean, signal: SignalState, heading: number | null) {
  const stale = signal !== 'live';
  const label = escapeHtml((name ?? '').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase() || '🛵');
  const bg = stale ? '#9ca3af' : '#16a34a';
  const glow = stale ? 'rgba(107,114,128,.35)' : 'rgba(22,163,74,.45)';
  const ring = selected ? `box-shadow:0 0 0 4px #fbbf24,0 4px 10px ${glow}` : `box-shadow:0 4px 10px ${glow}`;
  const caption = escapeHtml([name, stale && t(SIGNAL_LABEL[signal])].filter(Boolean).join(' · '));
  const arrow = heading == null || stale ? '' : `<div style="position:absolute;inset:-12px;transform:rotate(${heading}deg)"><div style="width:0;height:0;margin:0 auto;border:6px solid transparent;border-top:0;border-bottom:9px solid ${bg}"></div></div>`;
  return L.divIcon({
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;cursor:pointer;${stale ? 'opacity:.75' : ''}">
        <div style="position:relative;width:34px;height:34px">${arrow}<div style="position:relative;font-size:14px;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:${bg};color:white;font-weight:700;${ring};border:2px solid white">${label}</div></div>
        ${caption ? `<div style="background:rgba(255,255,255,0.95);border-radius:6px;padding:1px 6px;font-size:10px;font-weight:600;color:#1f2937;box-shadow:0 1px 3px rgba(0,0,0,.15);white-space:nowrap">${caption}</div>` : ''}
      </div>
    `,
    className: '',
    iconSize: [60, 50],
    iconAnchor: [30, 17]
  });
}

/** Small and grey: an old place, not a rider at work. */
function lastKnownIcon() {
  return L.divIcon({
    html: `<div style="display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#9ca3af;border:2px dashed #fff;font-size:12px;box-shadow:0 1px 4px rgba(0,0,0,.3);opacity:.85">🛵</div>`,
    className: '',
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
}

/** A Leaflet point as plain numbers. */
const pick = ({ x, y }: L.Point) => ({ x, y });

function groupIcon(n: number) {
  return L.divIcon({
    html: `<div style="display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:#15803d;color:white;font-weight:700;font-size:15px;border:3px solid white;box-shadow:0 3px 10px rgba(0,0,0,.35)">${n}</div>`,
    className: '',
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });
}

function orderIcon() {
  return L.divIcon({
    html: `<div style="font-size:18px;background:#fff;border:3px solid #dc2626;border-radius:10px;width:34px;height:34px;display:grid;place-items:center;box-shadow:0 2px 8px rgba(220,38,38,.45)">📦</div>`,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function branchIcon() {
  return L.divIcon({
    html: `<div style="font-size:18px;background:#fff;border:2px solid #ea580c;border-radius:50%;width:30px;height:30px;display:grid;place-items:center;box-shadow:0 2px 6px rgba(234,88,12,.4)">🍽️</div>`,
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
}

function customerIcon() {
  return L.divIcon({
    html: `<div style="font-size:16px;background:#fff;border:2px solid #2563eb;border-radius:50%;width:26px;height:26px;display:grid;place-items:center;box-shadow:0 2px 5px rgba(37,99,235,.35)">🏠</div>`,
    className: '',
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
}

function foundPlaceIcon() {
  return L.divIcon({
    html: `<div style="font-size:18px;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#7c3aed;border:2px solid white;box-shadow:0 2px 8px rgba(0,0,0,.35)">📍</div>`,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

/** Map centre that puts a rider in the part the rider panel leaves free: it is at the bottom on phones, else on the right. */
function besidePanel(map: L.Map, at: LatLng, zoom: number): L.LatLng {
  const phone = window.innerWidth < 640;
  const shift: L.PointTuple = phone ? [0, map.getSize().y * 0.27] : [180, 0];
  return map.unproject(map.project([at.lat, at.lng], zoom).add(shift), zoom);
}

export function matchesStatus(pos: RiderPosition, filter: StatusFilter): boolean {
  if (filter === 'ALL') return true;
  const s = pos.status ?? 'IDLE';
  if (filter === 'IDLE') return s === 'IDLE';
  // "On delivery" = has the food; "Awaiting pickup" = heading to the restaurant
  // (accepted) or an offer still waiting for the rider to accept.
  if (filter === 'ON_DELIVERY') return s === 'PICKED_UP';
  if (filter === 'AWAITING_PICKUP') return s === 'ACCEPTED' || s === 'PENDING';
  if (filter === 'SIGNAL_LOST') return Boolean(pos.stale);
  return true;
}

export function LiveRiderFleetMap({
  channel,
  initial = [],
  center,
  height = '420px',
  branches = [],
  zones = NO_ZONES,
  customers = [],
  statusFilter = 'ALL',
  visibleLayers = { branches: true, customers: false, trails: false },
  sort = 'help',
  onSort = () => {},
  isSuperAdmin = false,
  waitingOrders = NO_ORDERS,
  canAssign = false,
  onOrdersChanged,
  pollUrl,
  onPositionsChange,
  onCustomersChange,
  onWaitingChange
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapRef = useRef<Basemap | null>(null);
  const markers = useRef<Map<string, { marker: L.Marker; look: string; at: LatLng }>>(new Map());
  const headings = useRef<Map<string, number>>(new Map());
  const groupsRef = useRef<{ layer: L.LayerGroup; key: string } | null>(null);
  const syncFrame = useRef(0);
  const statusFilterRef = useRef(statusFilter);
  statusFilterRef.current = statusFilter;
  const [follow, setFollow] = useState(true);
  const followRef = useRef(follow);
  followRef.current = follow;
  const branchMarkers = useRef<L.Marker[]>([]);
  const customerMarkers = useRef<L.Marker[]>([]);
  const positions = useRef<Map<string, RiderPosition>>(new Map(initial.map((r) => [r.riderId, r])));
  const [count, setCount] = useState(initial.length);
  const [lastUpdateAt, setLastUpdateAt] = useState<number | null>(initial.length ? Date.now() : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trailPings, setTrailPings] = useState<{ lat: number; lng: number; at: string }[]>([]);
  // Poll backstop state: surfaces a quiet banner if the REST endpoint fails,
  // and tracks whether the very first poll has resolved (so the empty-state
  // copy doesn't flash before we know the fleet is genuinely empty).
  const [pollError, setPollError] = useState(false);
  const [polledOnce, setPolledOnce] = useState(false);
  // Keep the latest selectedId reachable from the polling closure without
  // re-subscribing the interval every time the selection changes.
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [now, setNow] = useState(() => Date.now());
  const [measuring, setMeasuring] = useState(false);
  const measuringRef = useRef(measuring);
  measuringRef.current = measuring;
  const [showKeys, setShowKeys] = useState(false);

  /** Makes the pins match `positions`, the filter and the selection. The only place that touches rider pins. */
  const syncPins = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const shown = Array.from(positions.current.values()).filter((p) => matchesStatus(p, statusFilterRef.current));
    const single = new Set(shown.map((p) => p.riderId));
    const groups: FleetRider[][] = [];
    if (shown.length > GROUP_ABOVE && map.getZoom() < GROUP_BELOW_ZOOM) {
      const points = shown
        .filter((p) => p.riderId !== selectedIdRef.current)
        .map((rider) => ({ rider, ...pick(map.project([rider.lat, rider.lng])) }));
      for (const cell of groupByCell(points, GROUP_CELL_PX)) {
        if (cell.length < 2) continue;
        groups.push(cell.map((c) => c.rider));
        for (const c of cell) single.delete(c.rider.riderId);
      }
    }

    for (const [id, m] of markers.current) {
      if (single.has(id)) continue;
      m.marker.remove();
      markers.current.delete(id);
    }
    for (const id of single) {
      const p = positions.current.get(id)!;
      const heading = headings.current.get(id) ?? null;
      const selected = id === selectedIdRef.current;
      const signal = signalState(p.seenAt ?? p.at, Date.now());
      const look = [p.name, selected, signal, heading].join('|');
      const m = markers.current.get(id);
      if (!m) {
        const marker = L.marker([p.lat, p.lng], { icon: riderIcon(p.name, selected, signal, heading), title: p.name ?? 'Rider' }).addTo(map);
        marker.on('click', () => { setFollow(true); setSelectedId(id); });
        markers.current.set(id, { marker, look, at: p });
        continue;
      }
      if (m.look !== look) { m.marker.setIcon(riderIcon(p.name, selected, signal, heading)); m.look = look; }
      if (m.at.lat !== p.lat || m.at.lng !== p.lng) {
        glideMarker(m.marker, p);
        m.at = p;
        if (selected && followRef.current) map.panTo(besidePanel(map, p, map.getZoom()), { animate: true, duration: 0.6 });
      }
    }

    const key = groups.map((g) => g.map((p) => p.riderId).join()).join('|') + map.getZoom();
    if (groupsRef.current?.key === key) return;
    groupsRef.current?.layer.remove();
    const layer = L.layerGroup(groups.map((g) => {
      const bounds = L.latLngBounds(g.map((p) => [p.lat, p.lng] as [number, number]));
      return L.marker(bounds.getCenter(), { icon: groupIcon(g.length), title: `${g.length} riders. Zoom in to see them.` })
        .on('click', () => map.flyToBounds(bounds, { padding: [60, 60], maxZoom: GROUP_BELOW_ZOOM, duration: 0.6 }));
    })).addTo(map);
    groupsRef.current = { layer, key };
  }, []);

  /** Many frames can arrive at once: draw them together. */
  const scheduleSync = useCallback(() => {
    cancelAnimationFrame(syncFrame.current);
    syncFrame.current = requestAnimationFrame(syncPins);
  }, [syncPins]);

  /** Stores a rider's newest row and works out which way they are going. */
  const place = useCallback((next: RiderPosition) => {
    const prev = positions.current.get(next.riderId);
    const heading = prev && headingOf(prev, next);
    if (heading != null) headings.current.set(next.riderId, Math.round(heading / 15) * 15);
    positions.current.set(next.riderId, next);
  }, []);

  // Init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const seedCenter = center
      ?? (initial[0] ? { lat: initial[0].lat, lng: initial[0].lng } : { lat: 16.3067, lng: 80.4365 });
    const map = L.map(containerRef.current, {
      center: [seedCenter.lat, seedCenter.lng],
      zoom: 12,
      scrollWheelZoom: true,
      zoomControl: false
    });
    mapRef.current = map;
    basemapRef.current = addBasemap(map);
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
    map.on('dragstart', () => setFollow(false));
    map.on('zoomend', scheduleSync);
    map.on('click', (e) => {
      if (measuringRef.current) return;
      setFoundOrder(null);
      setFound({ lat: e.latlng.lat, lng: e.latlng.lng, label: 'Point on the map' });
    });
    syncPins();

    // A link to a map view wins over showing everybody.
    const showLinkedView = () => {
      const view = readViewHash(window.location.hash);
      if (view) { setFollow(false); map.setView([view.lat, view.lng], view.zoom); }
      return Boolean(view);
    };
    window.addEventListener('hashchange', showLinkedView);
    if (!showLinkedView() && initial.length >= 2) {
      const bounds = L.latLngBounds(initial.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }

    return () => {
      cancelAnimationFrame(syncFrame.current);
      window.removeEventListener('hashchange', showLinkedView);
      map.remove();
      mapRef.current = null;
      groupsRef.current = null;
      markers.current.clear();
      branchMarkers.current = [];
      customerMarkers.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Searched or clicked place, or the pickup of a waiting order: a temporary labelled pin
  const [found, setFound] = useState<Place | null>(null);
  const [foundOrder, setFoundOrder] = useState<WaitingOrder | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !found) return;
    const m = L.marker([found.lat, found.lng], { icon: foundPlaceIcon(), zIndexOffset: 1000 })
      .bindTooltip(escapeHtml(found.label), { direction: 'top', offset: [0, -14], permanent: true })
      .addTo(map);
    return () => { m.remove(); };
  }, [found]);

  function goTo(place: Place) {
    setFoundOrder(null);
    setFound(place);
    setFollow(false);
    const map = mapRef.current;
    map?.flyTo([place.lat, place.lng], Math.max(map.getZoom(), 15), { duration: 0.6 });
  }

  function openOrder(order: WaitingOrder) {
    const from = order.pickup ?? order.drop;
    if (!from) return;
    goTo({ ...from, label: `Order ${order.code} · pick up at ${order.branchName}` });
    setFoundOrder(order);
  }
  const openOrderRef = useRef(openOrder);
  openOrderRef.current = openOrder;

  // An order that found a rider leaves the list, and its panel with it.
  const foundOrderId = foundOrder?.id;
  useEffect(() => {
    if (!foundOrderId || waitingOrders.some((o) => o.id === foundOrderId)) return;
    setFoundOrder(null);
    setFound(null);
  }, [waitingOrders, foundOrderId]);

  // Orders waiting for a rider, at the customer's end
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    for (const o of waitingOrders) {
      const at = o.drop ?? o.pickup;
      if (!at) continue;
      L.marker([at.lat, at.lng], { icon: orderIcon(), title: `Order ${o.code} needs a rider`, zIndexOffset: 500 })
        .bindTooltip(escapeHtml(`${o.code} needs a rider`), { direction: 'top', offset: [0, -14] })
        .on('click', () => openOrderRef.current(o))
        .addTo(layer);
    }
    return () => { layer.remove(); };
  }, [waitingOrders]);

  // Busy areas: one soft spot per order on the road or waiting; where they overlap it gets darker.
  // shortcut: overlapping circles, not a density grid; use one if a city has hundreds of orders at a time.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !visibleLayers.heat) return;
    const layer = L.layerGroup().addTo(map);
    for (const p of [...customers, ...waitingOrders.map((o) => o.drop)]) {
      if (typeof p?.lat !== 'number' || typeof p.lng !== 'number') continue;
      for (const radius of [40, 24]) {
        L.circleMarker([p.lat, p.lng], { radius, stroke: false, fillColor: '#dc2626', fillOpacity: 0.14, interactive: false }).addTo(layer);
      }
    }
    return () => { layer.remove(); };
  }, [customers, waitingOrders, visibleLayers.heat]);

  // Delivery zones: under the pins, and a click still reaches the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !visibleLayers.zones) return;
    const layer = L.layerGroup().addTo(map);
    for (const z of zones) {
      const branch = branches.find((b) => b.id === z.branchId)?.name;
      zoneShape(z, { color: '#0d9488', weight: 2, fillOpacity: 0.07, className: '!outline-none' })
        ?.bindTooltip(escapeHtml(branch ? `${branch} · ${z.name}` : z.name), { sticky: true })
        .addTo(layer);
    }
    return () => { layer.remove(); };
  }, [zones, branches, visibleLayers.zones]);

  // Branches layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    branchMarkers.current.forEach((m) => m.remove());
    branchMarkers.current = [];
    if (!visibleLayers.branches) return;
    for (const b of branches) {
      if (typeof b.lat !== 'number' || typeof b.lng !== 'number') continue;
      const m = L.marker([b.lat, b.lng], { icon: branchIcon() })
        .bindTooltip(escapeHtml(b.name), { direction: 'top', offset: [0, -10] })
        .addTo(map);
      branchMarkers.current.push(m);
    }
  }, [branches, visibleLayers.branches]);

  // Customers layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    customerMarkers.current.forEach((m) => m.remove());
    customerMarkers.current = [];
    if (!visibleLayers.customers) return;
    for (const c of customers) {
      if (typeof c.lat !== 'number' || typeof c.lng !== 'number') continue;
      const m = L.marker([c.lat, c.lng], { icon: customerIcon() })
        .bindTooltip(escapeHtml(c.name ?? 'Customer'), { direction: 'top', offset: [0, -8] })
        .addTo(map);
      customerMarkers.current.push(m);
    }
  }, [customers, visibleLayers.customers]);

  // Filter, selection: restyle and show or hide pins
  useEffect(() => { scheduleSync(); }, [statusFilter, selectedId, scheduleSync]);

  // Go to a rider when they are selected, or followed again
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const p = positions.current.get(selectedId);
    if (!p) return;
    const zoom = Math.max(map.getZoom(), 14);
    if (follow) map.flyTo(besidePanel(map, p, zoom), zoom, { animate: true, duration: 0.6 });
  }, [selectedId, follow]);

  // Signal sweep (every 5 s): a rider whose app has been silent longer than
  // the auto-offline window turns grey ("signal lost") instead of looking
  // live. Without a poll (restaurant view) nobody else prunes, so riders silent
  // for NO_POLL_DROP_MS leave the map; with a poll, membership is the poll's job.
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setNow(now);
      scheduleSync(); // late turns into lost without a new position
      let changed = false;
      for (const [id, p] of Array.from(positions.current)) {
        const seen = p.seenAt ?? p.at;
        if (!pollUrl && now - new Date(seen).getTime() > NO_POLL_DROP_MS) {
          positions.current.delete(id);
          if (id === selectedIdRef.current) setSelectedId(null);
          changed = true;
          continue;
        }
        const stale = isStale(seen, now);
        if (stale !== Boolean(p.stale)) {
          positions.current.set(id, { ...p, stale });
          changed = true;
        }
      }
      if (changed) {
        setCount(positions.current.size);
        onPositionsChange?.(Array.from(positions.current.values()));
      }
    }, 5_000);
    return () => clearInterval(t);
  }, [onPositionsChange, pollUrl, scheduleSync]);

  useSSE(channel, {
    onMessage: (e: any) => {
      if (e?.kind !== 'rider:position') return;
      const prev = positions.current.get(e.riderId);
      // With a poll, the poll decides who is on the map (it knows who is
      // online and what they are doing); an SSE frame for an unknown rider
      // waits for the next poll instead of creating a status-less ghost pin.
      if (!prev && pollUrl) return;
      const next = mergeSse(prev, e);
      if (!next) return; // out-of-order frame: never rewind a pin
      place(next);
      scheduleSync();
      setCount(positions.current.size);
      setLastUpdateAt(Date.now());
      onPositionsChange?.(Array.from(positions.current.values()));
    }
  });

  // REST poll backstop — every ~4s, pull the authoritative list of online
  // riders + their stored positions and reconcile the map. This guarantees a
  // rider stays plotted even if their SSE frames are dropped, and prunes pins
  // for riders who have gone offline. SSE still drives sub-second motion; the
  // poll just keeps the picture honest.
  useEffect(() => {
    if (!pollUrl) return;
    let cancelled = false;

    async function tick() {
      try {
        const res = await fetch(pollUrl!, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const rows: RiderPosition[] = Array.isArray(data?.riders) ? data.riders : [];
        if (Array.isArray(data?.customers)) onCustomersChange?.(data.customers);
        if (Array.isArray(data?.waiting)) onWaitingChange?.(data.waiting);
        const seen = new Set<string>();
        let changed = false;

        for (const row of rows) {
          if (typeof row?.lat !== 'number' || typeof row?.lng !== 'number' || !row.riderId) continue;
          seen.add(row.riderId);
          const prev = positions.current.get(row.riderId);
          // Status / leg / signal come from the poll (authoritative); the
          // position never rewinds behind a newer SSE fix.
          const next = mergePolled(prev, row);
          const sameState = prev && prev.lat === next.lat && prev.lng === next.lng
            && prev.stale === next.stale && prev.name === next.name && prev.status === next.status
            && prev.orderId === next.orderId && prev.activeOrders === next.activeOrders
            && prev.at === next.at && prev.seenAt === next.seenAt && prev.accuracyM === next.accuracyM
            && JSON.stringify(prev.device) === JSON.stringify(next.device)
            && prev.dest?.lat === next.dest?.lat && prev.dest?.lng === next.dest?.lng;
          if (sameState) continue;
          place(next);
          changed = true;
        }

        // Prune riders the endpoint no longer reports as online.
        for (const id of Array.from(positions.current.keys())) {
          if (seen.has(id)) continue;
          positions.current.delete(id);
          if (id === selectedIdRef.current) setSelectedId(null);
          changed = true;
        }

        setPollError(false);
        setPolledOnce(true);
        if (changed) {
          scheduleSync();
          setCount(positions.current.size);
          setLastUpdateAt(Date.now());
          onPositionsChange?.(Array.from(positions.current.values()));
        }
      } catch {
        if (!cancelled) {
          setPollError(true);
          setPolledOnce(true);
        }
      }
    }

    tick();
    const t = setInterval(tick, 4_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollUrl, onPositionsChange, onCustomersChange, onWaitingChange]);

  const listed = sortRiders(Array.from(positions.current.values()).filter((p) => matchesStatus(p, statusFilter)), sort, now);
  function select(id: string) {
    setFollow(true);
    setSelectedId(id);
  }

  // How far off a fix may be: for the chosen rider, and for everyone whose fix is poor. Only platform rows carry it.
  const circles = listed.filter((r) => r.accuracyM != null && (r.riderId === selectedId || r.accuracyM > POOR_ACCURACY_M));
  const circlesKey = circles.map((r) => [r.lat, r.lng, r.accuracyM].join()).join('|');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !circlesKey) return;
    const layer = L.layerGroup().addTo(map);
    for (const c of circlesKey.split('|')) {
      const [lat, lng, radius] = c.split(',').map(Number) as [number, number, number];
      L.circle([lat, lng], { radius, color: '#2563eb', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(layer);
    }
    return () => { layer.remove(); };
  }, [circlesKey]);

  // Last known places of riders who are off duty
  const showLastKnown = isSuperAdmin && Boolean(visibleLayers.lastKnown);
  const [lastKnown, setLastKnown] = useState<LastKnownRider[] | null>(null);
  useEffect(() => {
    if (!showLastKnown) return setLastKnown(null);
    let stopped = false;
    const load = () => fetch('/api/platform/riders/last-known', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (!stopped) setLastKnown(d.riders); })
      .catch(() => { /* the next try is a minute away; the pins that are there carry their age */ });
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, LAST_KNOWN_EVERY_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [showLastKnown]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !lastKnown) return;
    const layer = L.layerGroup().addTo(map);
    for (const r of lastKnown) {
      if (positions.current.has(r.riderId)) continue; // came on duty since
      const label = `${r.name} · ${t(SIGNAL_LABEL.off_duty)} · ${t(formatAgo(r.at, Date.now()))}`;
      L.marker([r.lat, r.lng], { icon: lastKnownIcon(), title: label, alt: label, zIndexOffset: -500 })
        .bindTooltip(escapeHtml(label), { direction: 'top', offset: [0, -10] })
        .addTo(layer);
    }
    return () => { layer.remove(); };
  }, [lastKnown]);

  function closePanel() {
    setSelectedId(null);
    setTrailPings([]);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const el = e.target as HTMLElement;
    // A dialog opened from here is outside this element but its keys still arrive.
    if (e.ctrlKey || e.metaKey || e.altKey || !e.currentTarget.contains(el) || el.closest('input, select, textarea')) return;
    const step = (by: number) => {
      if (!listed.length) return;
      const i = listed.findIndex((r) => r.riderId === selectedId);
      select(listed[i < 0 ? (by > 0 ? 0 : listed.length - 1) : (i + by + listed.length) % listed.length]!.riderId);
    };
    const keys: Record<string, () => void> = {
      n: () => step(1),
      p: () => step(-1),
      f: () => { if (selectedId) setFollow((v) => !v); },
      '0': fitAll,
      m: () => setMeasuring((v) => !v),
      '?': () => setShowKeys((v) => !v),
      escape: () => { if (showKeys) setShowKeys(false); else if (measuring) setMeasuring(false); else if (selectedId) closePanel(); },
    };
    const act = keys[e.key.toLowerCase()];
    if (!act) return;
    e.preventDefault();
    act();
  }

  const selectedPos = (selectedId && positions.current.get(selectedId)) || null;
  const [routes, setRoutes] = useState<Record<string, RiderRoute | null>>({});
  const onRoute = useCallback((id: string, route: RiderRoute | null) => setRoutes((all) => ({ ...all, [id]: route })), []);
  // Paths for everybody on a delivery, without a click. shortcut: the first 10 riders and the selected one, as each asks the
  // road engine again every minute; raise it together with the limit of /api/geo/route.
  const onTheRoad = listed.filter((r) => r.dest && signalState(r.seenAt ?? r.at, now) !== 'lost').slice(0, 10);
  if (selectedPos?.dest && !onTheRoad.some((r) => r.riderId === selectedPos.riderId)) onTheRoad.push(selectedPos);

  function fitAll() {
    const map = mapRef.current;
    const points: LatLng[] = [
      ...Array.from(positions.current.values()).filter((p) => matchesStatus(p, statusFilter)),
      ...waitingOrders.flatMap((o) => o.drop ?? o.pickup ?? []),
      ...(visibleLayers.branches ? branches : []),
    ];
    if (!map || points.length === 0) return;
    setFollow(false);
    map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40], maxZoom: 16 });
  }

  /** Dialogs open outside the map, so full screen would hide them. */
  function openAssign(orderId: string) {
    if (document.fullscreenElement) void document.exitFullscreen();
    setAssigning(orderId);
  }

  // Toggling the trail switch lives in the panel header; expose a handler.
  const [panelTrailOn, setPanelTrailOn] = useState(visibleLayers.trails);
  useEffect(() => { setPanelTrailOn(visibleLayers.trails); }, [visibleLayers.trails]);

  return (
    <div className="space-y-3">
      <SearchBox onPick={goTo} onClear={() => { setFound(null); setFoundOrder(null); }} near={() => mapRef.current?.getCenter()}
        known={branches.map((b) => ({ label: b.name, lat: b.lat, lng: b.lng }))} showFirst />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]" onKeyDown={onKeyDown}>
      <div className="relative overflow-hidden rounded-xl border" style={{ height }}>
        {/* z-0 keeps Leaflet's own layers under the buttons and panels. */}
        <div ref={containerRef} className="z-0 h-full w-full" />
        {/* Customer pins carry their order's id, so the drop is known here before the food is picked up. */}
        {onTheRoad.map((r) => (
          <RiderPath key={r.riderId} mapRef={mapRef} rider={r} drop={customers.find((c) => c.id === r.orderId) ?? null} selected={r.riderId === selectedId} onRoute={onRoute} />
        ))}
        <MapControls mapRef={mapRef} onFit={fitAll}>
          <PillButton onClick={() => setMeasuring((v) => !v)} title="Measure a distance" pressed={measuring}><Ruler className="size-4" /></PillButton>
          <PillButton onClick={() => setShowKeys((v) => !v)} title="Keyboard shortcuts" pressed={showKeys}><Keyboard className="size-4" /></PillButton>
        </MapControls>
        {measuring && <MeasureTool mapRef={mapRef} onClose={() => setMeasuring(false)} />}
        {showKeys && (
          <section aria-label="Keyboard shortcuts" className="absolute left-3 top-14 z-[450] w-64 rounded-xl border bg-card p-3 text-xs shadow-lg">
            <h3 className="mb-1.5 text-sm font-medium">Keyboard shortcuts</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {SHORTCUTS.map(([key, label]) => (
                <div key={key} className="contents">
                  <dt><kbd className="rounded border bg-muted px-1.5 font-mono">{key}</kbd></dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-muted-foreground">Click the map or the rider list first.</p>
          </section>
        )}
        <StyleToggle onChange={(id) => basemapRef.current?.setStyle(id)} />
        <div className="absolute top-3 left-3 right-16 z-[400] flex flex-wrap items-center gap-2 pointer-events-none">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/95 backdrop-blur px-3 py-1 text-xs font-medium shadow">
            <span className="relative inline-flex">
              <span className="size-2 rounded-full bg-success" />
              <span className="absolute inset-0 size-2 rounded-full bg-success pulse-soft" />
            </span>
            {count} {count === 1 ? 'rider' : 'riders'} live
          </div>
          <div className="flex items-center gap-2">
            {pollError && (
              <div className="rounded-full bg-warning/95 text-warning-foreground px-2.5 py-1 text-[11px] font-medium shadow">
                Reconnecting…
              </div>
            )}
            {lastUpdateAt && (
              <div className="rounded-full bg-white/95 backdrop-blur px-2.5 py-1 text-[11px] text-muted-foreground shadow">
                Updated <UpdatedAgo at={lastUpdateAt} />
              </div>
            )}
          </div>
        </div>
        {count === 0 && (
          <div role="status" className="absolute inset-x-3 bottom-6 z-[400] mx-auto max-w-sm rounded-lg bg-white/95 px-3 py-2 text-center shadow pointer-events-none">
            {pollUrl && !polledOnce ? (
              <>
                <div className="text-sm font-medium text-muted-foreground">Loading live riders…</div>
                <div className="text-xs text-muted-foreground mt-1">Fetching the fleet's latest positions.</div>
              </>
            ) : pollError ? (
              <>
                <div className="text-sm font-medium text-muted-foreground">Can't reach the live feed</div>
                <div className="text-xs text-muted-foreground mt-1">Trying again. Riders will come back on the map shortly.</div>
              </>
            ) : (
              <>
                <div className="text-sm font-medium text-muted-foreground">No riders on the map right now</div>
                <div className="text-xs text-muted-foreground mt-1">They appear here as soon as their app sends a location.</div>
              </>
            )}
          </div>
        )}

        {selectedPos && (
          <RiderPanel
            rider={{
              riderId: selectedPos.riderId,
              name: selectedPos.name ?? 'Rider',
              lat: selectedPos.lat,
              lng: selectedPos.lng,
              at: selectedPos.at,
              seenAt: selectedPos.seenAt,
              device: selectedPos.device,
              status: selectedPos.status,
              orderId: selectedPos.orderId
            }}
            isSuperAdmin={isSuperAdmin}
            route={routes[selectedPos.riderId] ?? null}
            following={follow}
            onFollow={setFollow}
            trailVisible={panelTrailOn}
            onToggleTrail={(next) => setPanelTrailOn(next)}
            onClose={closePanel}
            onPings={(pings) => setTrailPings(pings)}
          />
        )}

        {/* When the user toggles trail from the panel, swap visibility. Note: the
            panel only flips its local switch; we also have to drive `visibleLayers.trails`
            for the polyline render effect. We piggyback on panelTrailOn to gate. */}
        <TrailGate
          active={panelTrailOn && Boolean(selectedId) && trailPings.length >= 2}
          map={mapRef}
          pings={trailPings}
        />
      </div>
      <RiderList riders={listed} routes={routes} sort={sort} onSort={onSort} selectedId={selectedId} onSelect={select} showDevice={isSuperAdmin} now={now} height={height} />
      </div>
      {found && (
        <FoundPlacePanel
          place={found}
          riders={Array.from(positions.current.values())}
          onSelectRider={select}
          freeOnly={Boolean(foundOrder)}
          emptyText={foundOrder && canAssign ? 'This map shows only riders already on your orders. “Choose a rider” lists everyone who can take it.' : undefined}
          action={foundOrder && (canAssign ? (
            <Button type="button" className="h-11 w-full sm:w-auto" onClick={() => openAssign(foundOrder.id)}>Choose a rider for {foundOrder.code}</Button>
          ) : (
            <Button asChild className="h-11 w-full sm:w-auto"><a href={`/platform/orders?q=${encodeURIComponent(foundOrder.code)}`}>Open order {foundOrder.code}</a></Button>
          ))}
        />
      )}
      {waitingOrders.length > 0 && (
        <section aria-label="Orders waiting for a rider" className="rounded-xl border bg-card p-3 text-sm">
          <h3 className="font-medium">{waitingOrders.length === 1 ? '1 order needs' : `${waitingOrders.length} orders need`} a rider</h3>
          <ul className="mt-1 max-h-64 divide-y overflow-y-auto">
            {waitingOrders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0 truncate"><span className="font-mono">{o.code}</span> <TestBadge code={o.code} /> · {o.branchName}</span>
                <span className="flex shrink-0 gap-2">
                  {(o.pickup ?? o.drop) && <Button type="button" variant="outline" className="h-11" onClick={() => openOrder(o)}>Show</Button>}
                  {canAssign && <Button type="button" className="h-11" onClick={() => openAssign(o.id)}>Assign</Button>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {assigning && <AssignRiderDialog orderId={assigning} onClose={() => { setAssigning(null); onOrdersChanged?.(); }} />}
    </div>
  );
}

/** The route still ahead of one rider: solid to the next stop, lighter from there to the customer. No line for an estimate. */
function RiderPath({ mapRef, rider, drop, selected, onRoute }: {
  mapRef: React.RefObject<L.Map | null>;
  rider: FleetRider;
  drop: LatLng | null;
  selected: boolean;
  onRoute: (riderId: string, route: RiderRoute | null) => void;
}) {
  const route = useRiderRoute(rider, drop, selected ? 30_000 : 60_000);
  const { riderId, lat, lng } = rider;
  useEffect(() => {
    onRoute(riderId, route);
    return () => onRoute(riderId, null);
  }, [onRoute, riderId, route]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route) return;
    const layer = L.layerGroup().addTo(map);
    const weight = selected ? 5 : 3;
    const draw = (line: LatLng[], color: string) => {
      L.polyline(line, { color: '#fff', weight: weight + 4, opacity: 0.9, interactive: false }).addTo(layer);
      L.polyline(line, { color, weight, interactive: false }).addTo(layer);
    };
    if (route.onward?.line) draw(route.onward.line, '#93b4f5');
    if (route.next.line) draw(remainingLine(route.next.line, { lat, lng }).line, '#2563eb');
    return () => { layer.remove(); };
  }, [mapRef, route, lat, lng, selected]);
  return null;
}

function UpdatedAgo({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - at) / 1000));
  return <>{s < 2 ? 'just now' : `${s}s ago`}</>;
}

/**
 * Pure-effect helper: draws a saffron polyline of the latest pings when
 * `active`, removes it otherwise. Kept as a child component so the parent's
 * `visibleLayers.trails` prop can compose with the panel's own toggle.
 */
function TrailGate({ active, map, pings }: { active: boolean; map: React.MutableRefObject<L.Map | null>; pings: { lat: number; lng: number }[] }) {
  const layer = useRef<L.Polyline | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (layer.current) { layer.current.remove(); layer.current = null; }
    if (!active || pings.length < 2) return;
    layer.current = L.polyline(pings.map((p) => [p.lat, p.lng] as [number, number]), {
      color: '#ea580c',
      weight: 4,
      opacity: 0.85,
      dashArray: '6 8',
      lineCap: 'round'
    }).addTo(m);
    return () => { layer.current?.remove(); layer.current = null; };
  }, [active, pings, map]);
  return null;
}
