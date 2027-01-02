/**
 * What a rider's phone tells us, in words: one main reason with one action. Same rules and words as the website
 * (apps/web/src/lib/rider-device.ts); the test in apps/web compares the two. Platform staff only: a restaurant's snapshot
 * never holds this. Import nothing native here.
 */
export interface DeviceHealth {
  model: string | null; osVersion: string | null; appVersion: string | null; network: string | null; battery: number | null; charging: boolean | null;
  locationPermission: string | null; preciseLocation: boolean | null; gpsOn: boolean | null; powerSaver: boolean | null; batteryOptimised: boolean | null;
  notifications: boolean | null; queued: number | null; /** A newer rider app is published. */ outdated: boolean; /** When the phone reported this. */ at: string;
}
export interface DeviceReason { text: string; action: string }

const REASON = {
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

export const batteryLow = (d: Pick<DeviceHealth, 'battery' | 'charging'> | null | undefined) => d?.battery != null && !d.charging && d.battery <= 20;

/** The one main reason, in the website's order. `heard`: the app was heard from just now. */
export function deviceReason(d: DeviceHealth | null | undefined, heard: boolean): DeviceReason | null {
  const code: keyof typeof REASON | null =
    d?.gpsOn === false ? 'gps_off'
    : d?.locationPermission === 'DENIED' ? 'permission_denied'
    : d?.locationPermission === 'WHILE_USING' ? 'while_using'
    : d?.preciseLocation === false ? 'approximate'
    : d?.batteryOptimised ? 'battery_optimised'
    : d?.powerSaver ? 'power_saver'
    : d?.network === 'NONE' ? 'no_internet'
    : d?.outdated ? 'old_app'
    : batteryLow(d) ? 'battery_low'
    : !heard ? 'silent'
    : null;
  return code && REASON[code];
}

const NETWORK: Record<string, string> = { CELLULAR: 'Mobile data', WIFI: 'Wi-Fi', NONE: 'No connection' };
const PERMISSION: Record<string, string> = { ALWAYS: 'All the time', WHILE_USING: 'Only while open', DENIED: 'Not allowed' };
const onOff = (v: boolean | null) => (v == null ? null : v ? 'On' : 'Off');

export interface DeviceFact { label: string; value: string; /** Needs a look. */ bad: boolean; /** A name or number, not a text of the app. */ raw?: boolean }
/** What the phone reported. A thing it did not report is left out, never guessed. */
export function deviceFacts(d: DeviceHealth): DeviceFact[] {
  const all: [string, string | null, boolean, true?][] = [
    ['Battery', d.battery == null ? null : d.charging ? `${d.battery}%, charging` : `${d.battery}%`, batteryLow(d)],
    ['Network', d.network && (NETWORK[d.network] ?? d.network.charAt(0) + d.network.slice(1).toLowerCase()), d.network === 'NONE'],
    ['Location switch', onOff(d.gpsOn), d.gpsOn === false],
    ['Location permission', d.locationPermission && (PERMISSION[d.locationPermission] ?? null), d.locationPermission !== 'ALWAYS'],
    ['Location type', d.preciseLocation == null ? null : d.preciseLocation ? 'Precise' : 'Approximate', d.preciseLocation === false],
    ['Background use', d.batteryOptimised == null ? null : d.batteryOptimised ? 'Limited by the phone' : 'Unrestricted', !!d.batteryOptimised],
    ['Power saver', onOff(d.powerSaver), !!d.powerSaver],
    ['Notifications', onOff(d.notifications), d.notifications === false],
    ['Points waiting', d.queued == null ? null : String(d.queued), false],
    ['App version', d.appVersion, d.outdated, true],
    ['Phone', [d.model, d.osVersion].filter(Boolean).join(' ') || null, false, true],
  ];
  return all.flatMap(([label, value, bad, raw]) => (value ? [{ label, value, bad, raw }] : []));
}
