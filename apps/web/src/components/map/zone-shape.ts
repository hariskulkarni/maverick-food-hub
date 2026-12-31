import L from 'leaflet';
import type { ZoneOutline } from '@/lib/geo/zone-file';

/** A delivery zone as a Leaflet shape; null for a pincode zone, which has no area. */
export function zoneShape(zone: ZoneOutline, style: L.PathOptions): L.Polygon | L.Circle | null {
  if (zone.type === 'POLYGON' && Array.isArray(zone.polygon)) {
    return L.polygon((zone.polygon as [number, number][]).map(([lng, lat]) => [lat, lng] as [number, number]), style);
  }
  if (zone.type === 'CIRCLE' && zone.centerLat != null && zone.centerLng != null && zone.radiusKm != null) {
    return L.circle([zone.centerLat, zone.centerLng], { ...style, radius: zone.radiusKm * 1000 });
  }
  return null;
}
