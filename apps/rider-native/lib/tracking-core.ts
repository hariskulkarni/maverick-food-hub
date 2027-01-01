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

/** With a position every 30 s this sends every 60 s: one lost message still keeps the rider inside the 2-minute window. */
const STILL_MS = 40_000;
const STILL_KM = 0.05;

/** Waiting at the place of the last message, which was sent a moment ago: nothing new to tell. */
export function standsStill(last: (LatLng & { at: number }) | null, points: LatLng[], now: number): boolean {
  if (!last) return false;
  const age = now - last.at;
  return age >= 0 && age < STILL_MS && points.every((p) => haversineKm(last, p) < STILL_KM);
}
