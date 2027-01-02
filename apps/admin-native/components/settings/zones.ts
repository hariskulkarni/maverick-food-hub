/** What the zone screens share. */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { zoneRing } from '@/lib/map-core';
import type { ZoneRow } from '@/lib/settings-rules';
import type { Shape } from './area-map';

export const zonesPath = (branchId: string) => `/api/admin/delivery-zones?branchId=${branchId}`;
export const shapeOf = (z: Pick<ZoneRow, 'name' | 'type' | 'polygon' | 'centerLat' | 'centerLng' | 'radiusKm'>, kind: Shape['kind']): Shape[] => {
  const ring = zoneRing({ ...z, id: '', branchId: '' });
  return ring ? [{ ring: ring.slice(0, -1), name: z.name, kind }] : [];
};
export async function shareText(name: string, text: string, mimeType: string) {
  const file = new File(Paths.cache, name);
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
