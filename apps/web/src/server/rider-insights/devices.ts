/**
 * Latest phone status of riders, for platform staff: the live map
 * (loadDeviceHealth) and the device health page + its CSV (loadDeviceRows).
 * Never call this for a restaurant's or a customer's response.
 */
import { prisma } from '../db';
import { ACTIVE_USER } from '../active-rider';
import { getActiveRelease } from '../app-releases';
import { deviceReason, helpRank, signalState, type DeviceHealth, type DeviceReason, type SignalState } from '@/lib/rider-device';

export async function loadDeviceHealth(riderIds: string[]): Promise<Map<string, DeviceHealth>> {
  const [rows, release] = await Promise.all([
    prisma.riderDeviceSnapshot.findMany({ where: { riderId: { in: riderIds } } }),
    getActiveRelease('ANDROID'),
  ]);
  return new Map(rows.map((d) => [d.riderId, {
    model: d.deviceModel,
    osVersion: [d.osName, d.osVersion].filter(Boolean).join(' ') || null,
    appVersion: d.appVersion,
    network: d.networkType,
    battery: d.batteryLevel,
    charging: d.charging,
    locationPermission: d.locationPermission,
    preciseLocation: d.preciseLocation,
    gpsOn: d.gpsOn,
    powerSaver: d.powerSaver,
    batteryOptimised: d.batteryOptimised,
    notifications: d.notifications,
    queued: d.queued,
    // Android only: an iPhone build number counts differently.
    outdated: !!release && d.osName?.toLowerCase() === 'android' && Number(d.appBuild) > 0 && Number(d.appBuild) < release.versionCode,
    at: d.capturedAt.toISOString(),
  }]));
}

export interface DeviceRow {
  riderId: string;
  name: string;
  phone: string | null;
  isTest: boolean;
  state: SignalState;
  /** Off duty because the app went silent, not because the rider chose it. */
  autoOffline: boolean;
  /** Last contact of any kind, and the last GPS fix. */
  seenAt: string | null;
  fixAt: string | null;
  device: DeviceHealth | null;
  reason: DeviceReason | null;
}

/** Every approved rider with an active account, who needs help first. */
export async function loadDeviceRows(now = Date.now()): Promise<DeviceRow[]> {
  const riders = await prisma.riderProfile.findMany({
    where: { approvedAt: { not: null }, user: ACTIVE_USER },
    select: { id: true, isOnline: true, user: { select: { name: true, phone: true, isTestAccount: true } } },
  });
  const ids = riders.map((r) => r.id);
  const [devices, heartbeats, lastEvents] = await Promise.all([
    loadDeviceHealth(ids),
    prisma.riderHeartbeat.findMany({ where: { riderId: { in: ids } }, select: { riderId: true, lastSeenAt: true, lastLocationAt: true } }),
    prisma.riderStatusEvent.findMany({
      where: { riderId: { in: ids } },
      distinct: ['riderId'],
      orderBy: [{ riderId: 'asc' }, { at: 'desc' }],
      select: { riderId: true, type: true },
    }),
  ]);
  const hb = new Map(heartbeats.map((h) => [h.riderId, h]));
  const auto = new Set(lastEvents.filter((e) => e.type === 'AUTO_OFFLINE').map((e) => e.riderId));
  return riders
    .map((r): DeviceRow => {
      const seenAt = hb.get(r.id)?.lastSeenAt.toISOString() ?? null;
      const state = signalState(seenAt, now, r.isOnline);
      const device = devices.get(r.id) ?? null;
      const autoOffline = !r.isOnline && auto.has(r.id);
      return {
        riderId: r.id,
        name: r.user.name?.trim() || r.user.phone || 'Rider',
        phone: r.user.phone,
        isTest: r.user.isTestAccount,
        state,
        autoOffline,
        seenAt,
        fixAt: hb.get(r.id)?.lastLocationAt?.toISOString() ?? null,
        device,
        reason: deviceReason(device, state, autoOffline),
      };
    })
    .sort((a, b) => helpRank(a, now) - helpRank(b, now) || a.name.localeCompare(b.name));
}
