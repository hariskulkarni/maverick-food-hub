/**
 * Pure geo helpers for delivery zones. No I/O, so the zone editor uses them in the browser too.
 */

/**
 * Ray-casting point-in-polygon. Ring points are [lng, lat]. The ring may be
 * open or closed (first point repeated as last); both behave identically.
 *
 * Boundary convention: ray-casting uses a half-open comparison, so points
 * exactly on an edge or vertex are resolved consistently but only
 * approximately (floating-point input, no exactness guarantee). Treat on-edge
 * results as unspecified; do not rely on them. Rings with fewer than 3
 * distinct points contain nothing.
 */
export function pointInPolygon(
  lng: number,
  lat: number,
  ring: [number, number][],
): boolean {
  let pts = ring;
  if (
    pts.length > 1 &&
    pts[0][0] === pts[pts.length - 1][0] &&
    pts[0][1] === pts[pts.length - 1][1]
  ) {
    pts = pts.slice(0, -1);
  }
  if (pts.length < 3) return false;

  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance in kilometres between two lat/lng points. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The parts of a delivery zone that say where it is. */
export interface ZoneArea {
  type: "POLYGON" | "CIRCLE" | "PINCODE";
  polygon: unknown;
  centerLat: number | null;
  centerLng: number | null;
  radiusKm: number | null;
  pincodes: string[];
}

export function zoneContains(zone: ZoneArea, loc: { lat: number; lng: number; pincode?: string }): boolean {
  switch (zone.type) {
    case "POLYGON": {
      const ring = parseRing(zone.polygon);
      return ring ? pointInPolygon(loc.lng, loc.lat, ring) : false;
    }
    case "CIRCLE":
      if (zone.centerLat == null || zone.centerLng == null || zone.radiusKm == null) return false;
      return (
        haversineKm({ lat: loc.lat, lng: loc.lng }, { lat: zone.centerLat, lng: zone.centerLng }) <=
        zone.radiusKm
      );
    case "PINCODE":
      return !!loc.pincode && zone.pincodes.includes(loc.pincode);
    default:
      return false;
  }
}

function parseRing(v: unknown): [number, number][] | null {
  if (!Array.isArray(v)) return null;
  const ring: [number, number][] = [];
  for (const p of v) {
    if (!Array.isArray(p) || typeof p[0] !== "number" || typeof p[1] !== "number") return null;
    ring.push([p[0], p[1]]);
  }
  return ring;
}
