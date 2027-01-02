/** Filters of the platform's rider list, the same as /platform/riders. No phone parts: tested in apps/web/__tests__/lib/admin-map-core.test.ts. */
import { matches } from './map-core';

export interface DirectoryRider {
  id: string; active: boolean; isOnline: boolean; currentLoad: number; rating: number | null; totalDeliveries: number; vehicleType: string; vehicleNumber: string | null;
  approvedAt: string | null; branch: { name: string } | null; training: { missing: number; overdue: number; titles: string[] };
  user: { id: string; name: string | null; phone: string | null; suspendedAt: string | null; deletedAt: string | null; isTestAccount: boolean };
}

export const RIDER_FILTERS = [
  { id: 'ACTIVE', label: 'Active' }, { id: 'ONLINE', label: 'On duty' }, { id: 'OFFLINE', label: 'Off duty' }, { id: 'UNAPPROVED', label: 'Not approved' },
  { id: 'SUSPENDED', label: 'Paused' }, { id: 'TRAINING', label: 'Training missing' }, { id: 'ALL', label: 'All' },
] as const;
export type DirectoryFilter = (typeof RIDER_FILTERS)[number]['id'];

export function inDirectory(r: DirectoryRider, f: DirectoryFilter): boolean {
  const open = !r.user.suspendedAt && !r.user.deletedAt;
  return f === 'ALL' ? true
    : f === 'ACTIVE' ? r.active
    : f === 'ONLINE' ? r.active && r.isOnline
    : f === 'OFFLINE' ? r.active && !r.isOnline
    : f === 'UNAPPROVED' ? open && !r.approvedAt
    : f === 'SUSPENDED' ? !!r.user.suspendedAt && !r.user.deletedAt
    : open && r.training.missing > 0;
}
export const findRiders = (riders: DirectoryRider[], f: DirectoryFilter, q: string) =>
  riders.filter((r) => inDirectory(r, f) && matches({ name: r.user.name, phone: r.user.phone, vehicle: r.vehicleNumber }, q));
