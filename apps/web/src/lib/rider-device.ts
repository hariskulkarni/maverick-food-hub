/**
 * What a rider's phone tells us, in words: signal state, one main reason with
 * one action, and who needs help first. Pure and browser-safe. Platform staff
 * only: this never goes into a restaurant's or a customer's response.
 * It explains silence; nothing here changes a rider's offers, pay or score.
 */
import { RIDER_SIGNAL_STALE_MS, type FleetRider } from '@/lib/live-fleet';

export const SIGNAL_LOST_MS = 5 * 60_000;
/** A fix less accurate than this is drawn as a circle and left out of trails. */
export const POOR_ACCURACY_M = 100;
export const BATTERY_WARN = 20;
export const BATTERY_URGENT = 10;
/** How long a rider whom the silence check set offline still counts as needing help. */
const AUTO_OFFLINE_HELP_MS = 12 * 3_600_000;

export type SignalState = 'live' | 'late' | 'lost' | 'off_duty';

export function signalState(seenAt: string | Date | null | undefined, now: number, onDuty = true): SignalState {
  if (!onDuty) return 'off_duty';
  const silent = seenAt ? now - new Date(seenAt).getTime() : Infinity;
  return silent > SIGNAL_LOST_MS ? 'lost' : silent > RIDER_SIGNAL_STALE_MS ? 'late' : 'live';
}

export const SIGNAL_LABEL: Record<SignalState, string> = {
  live: 'Live',
  late: 'Signal late',
  lost: 'Signal lost',
  off_duty: 'Off duty',
};

/** Latest phone status (RiderDeviceSnapshot). null = the app has not told us. */
export interface DeviceHealth {
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  network: string | null;
  battery: number | null;
  charging: boolean | null;
  locationPermission: string | null;
  preciseLocation: boolean | null;
  gpsOn: boolean | null;
  powerSaver: boolean | null;
  batteryOptimised: boolean | null;
  notifications: boolean | null;
  queued: number | null;
  /** A newer rider app is published. */
  outdated: boolean;
  /** When the phone reported this. */
  at: string;
}

export type ReasonCode =
  | 'gps_off' | 'permission_denied' | 'while_using' | 'approximate' | 'battery_optimised'
  | 'power_saver' | 'no_internet' | 'old_app' | 'battery_low' | 'silent';

export interface DeviceReason { code: ReasonCode; text: string; action: string }

const REASON: Record<ReasonCode, Omit<DeviceReason, 'code'>> = {
  gps_off: { text: 'The phone location switch is off', action: 'Ask the rider to turn on location in the phone settings.' },
  permission_denied: { text: 'The app may not use the location', action: 'Ask the rider to allow location for Flavrly Rider, “Allow all the time”.' },
  while_using: { text: 'Location works only while the app is open', action: 'Ask the rider to choose “Allow all the time” for location.' },
  approximate: { text: 'The phone shares only an approximate location', action: 'Ask the rider to turn on “Use precise location”.' },
  battery_optimised: { text: 'The phone may stop the app in the background', action: 'Ask the rider to set battery use to “Unrestricted” for Flavrly Rider.' },
  power_saver: { text: 'Power saver is on', action: 'Ask the rider to turn off power saver while working.' },
  no_internet: { text: 'The phone has no internet', action: 'Call the rider and ask them to check mobile data.' },
  old_app: { text: 'The rider app is an old version', action: 'Ask the rider to update the app from flavrly.in/rider-app.' },
  battery_low: { text: 'The battery is low', action: 'Ask the rider to charge the phone.' },
  silent: { text: 'The phone is silent and we do not know why', action: 'Call the rider and ask them to open the app.' },
};

export function batteryLevel(d: Pick<DeviceHealth, 'battery' | 'charging'> | null | undefined): 'ok' | 'low' | 'urgent' {
  if (d?.battery == null || d.charging || d.battery > BATTERY_WARN) return 'ok';
  return d.battery <= BATTERY_URGENT ? 'urgent' : 'low';
}

/** The one main reason, in the agreed order. Nothing for a rider who is off duty by choice. */
export function deviceReason(d: DeviceHealth | null | undefined, state: SignalState, autoOffline = false): DeviceReason | null {
  if (state === 'off_duty' && !autoOffline) return null;
  const code: ReasonCode | null =
    d?.gpsOn === false ? 'gps_off'
    : d?.locationPermission === 'DENIED' ? 'permission_denied'
    : d?.locationPermission === 'WHILE_USING' ? 'while_using'
    : d?.preciseLocation === false ? 'approximate'
    : d?.batteryOptimised ? 'battery_optimised'
    : d?.powerSaver ? 'power_saver'
    : d?.network === 'NONE' ? 'no_internet'
    : d?.outdated ? 'old_app'
    : batteryLevel(d) !== 'ok' ? 'battery_low'
    : state !== 'live' ? 'silent'
    : null;
  return code && { code, ...REASON[code] };
}

/** Lower needs help sooner. */
export function helpRank(
  r: { state: SignalState; device?: DeviceHealth | null; autoOffline?: boolean; seenAt?: string | null },
  now: number,
): number {
  if (r.state === 'off_duty') {
    const recent = r.autoOffline && r.seenAt && now - new Date(r.seenAt).getTime() < AUTO_OFFLINE_HELP_MS;
    return recent ? 3 : 7;
  }
  if (r.state === 'lost') return 0;
  const code = deviceReason(r.device, r.state)?.code;
  if (code === 'gps_off' || code === 'permission_denied') return 1;
  if (r.state === 'late') return 2;
  if (batteryLevel(r.device) === 'urgent') return 4;
  return code ? 5 : 6;
}

export type RiderSort = 'help' | 'name' | 'work';

const WORK: Record<string, number> = { PICKED_UP: 0, ACCEPTED: 1, PENDING: 2, IDLE: 3 };

/** The rider list beside the live map. */
export function sortRiders(riders: FleetRider[], sort: RiderSort, now: number): FleetRider[] {
  const rank = (r: FleetRider) =>
    sort === 'name' ? 0
    : sort === 'work' ? WORK[r.status ?? 'IDLE'] ?? 3
    : helpRank({ state: signalState(r.seenAt ?? r.at, now), device: r.device }, now);
  return [...riders].sort((a, b) => rank(a) - rank(b) || (a.name ?? '').localeCompare(b.name ?? '') || a.riderId.localeCompare(b.riderId));
}

export function networkLabel(type: string | null, gen?: string | null): string {
  if (!type) return 'Network —';
  if (type === 'CELLULAR') return gen ? `Mobile data ${gen.toUpperCase()}` : 'Mobile data';
  if (type === 'WIFI') return 'Wi-Fi';
  if (type === 'NONE') return 'No connection';
  return type.charAt(0) + type.slice(1).toLowerCase();
}
