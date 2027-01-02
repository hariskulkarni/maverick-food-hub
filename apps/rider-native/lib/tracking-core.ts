/**
 * Rules for tracking and phone status with no phone parts, tested in
 * apps/web/__tests__/lib/rider-tracking-core.test.ts: import nothing native here.
 */
import { haversineKm, type LatLng } from './geo';

/** Version of the location notice (app/location-disclosure.tsx). Must be one the server accepts; change both together. */
export const LOCATION_NOTICE = '2027-01-01';

/** Settings of the phone that explain why a rider goes silent. Absent = the phone did not say. */
export interface PhoneState {
  locationPermission?: 'ALWAYS' | 'WHILE_USING' | 'DENIED';
  /** False: the rider allowed an approximate location only. */
  preciseLocation?: boolean;
  /** The location switch of the phone. */
  gpsOn?: boolean;
  powerSaver?: boolean;
  /** True: Android may stop the app in the background. */
  batteryOptimised?: boolean;
  notifications?: boolean;
}

/**
 * Phone settings are sent only to a server that knows them (an older one drops the whole device
 * object), and only after the rider accepted the notice that names them.
 */
export const sharesPhoneState = (serverFields: number, acceptedNotice: string | null) =>
  serverFields >= 2 && acceptedNotice === LOCATION_NOTICE;

/** Below 20 percent and not charging: look for the position less often while waiting. */
export const savesBattery = (battery: number | undefined, charging: boolean | undefined) =>
  battery !== undefined && battery < 20 && !charging;

/**
 * Order, battery or language changed: do the position updates need a start with new settings? Never from the
 * background, where Android refuses it: an order accepted with the phone in the pocket must not end the tracking.
 */
export const updatesStep = (now: { started: boolean; sameSettings: boolean; background: boolean }): 'start' | 'keep' =>
  now.background || (now.started && now.sameSettings) ? 'keep' : 'start';

/** With a position every 30 s this sends every 60 s: one lost message still keeps the rider inside the 2-minute window. */
const STILL_MS = 40_000;
const STILL_KM = 0.05;

/** Waiting at the place of the last message, which was sent a moment ago: nothing new to tell. */
export function standsStill(last: (LatLng & { at: number }) | null, points: LatLng[], now: number): boolean {
  if (!last) return false;
  const age = now - last.at;
  return age >= 0 && age < STILL_MS && points.every((p) => haversineKm(last, p) < STILL_KM);
}

export type CheckId = 'gps' | 'permission' | 'precise' | 'battery' | 'power-saver' | 'internet' | 'notifications';
export const CHECKS: CheckId[] = ['gps', 'permission', 'precise', 'battery', 'power-saver', 'internet', 'notifications'];

/** What can stop tracking on this phone, the most important first. What the phone does not say is not a problem. */
export function phoneProblems(s: PhoneState & { internet?: boolean }): CheckId[] {
  const bad: Record<CheckId, boolean> = {
    gps: s.gpsOn === false,
    permission: s.locationPermission === 'DENIED' || s.locationPermission === 'WHILE_USING',
    precise: s.preciseLocation === false,
    battery: s.batteryOptimised === true,
    'power-saver': s.powerSaver === true,
    internet: s.internet === false,
    notifications: s.notifications === false,
  };
  return CHECKS.filter((id) => bad[id]);
}

const COLOR_OS = [
  'Open Settings, then Battery, then App battery management (or Battery usage), then Flavrly.',
  'Turn on "Allow background activity" and "Allow auto launch".',
];
const MAKERS: { names: string[]; steps: string[] }[] = [
  {
    names: ['xiaomi', 'redmi', 'poco'],
    steps: [
      'Open Settings, then Apps, then Manage apps, then Flavrly. Turn on "Autostart".',
      'On the same page open "Battery saver" and choose "No restrictions".',
    ],
  },
  { names: ['oppo', 'realme'], steps: COLOR_OS },
  {
    names: ['oneplus'],
    steps: [
      'Open Settings, then Apps, then App management, then Flavrly, then Battery usage.',
      'Turn on "Allow background activity" and "Allow auto launch".',
    ],
  },
  {
    names: ['vivo', 'iqoo'],
    steps: [
      'Open Settings, then Battery, then Background power consumption management, then Flavrly. Choose "Don\'t restrict background power usage".',
      'Open Settings, then Apps, then Autostart, and turn on Flavrly.',
    ],
  },
  {
    names: ['samsung'],
    steps: [
      'Open Settings, then Battery, then Background usage limits, then "Never sleeping apps". Add Flavrly.',
      'Open Settings, then Apps, then Flavrly, then Battery, and choose "Unrestricted".',
    ],
  },
];

/** Battery steps of the phone maker, from its model text such as "Xiaomi 2201117TI". Null for other makers. */
export const makerSteps = (model: string): string[] | null =>
  MAKERS.find((m) => m.names.some((n) => model.toLowerCase().startsWith(n)))?.steps ?? null;
