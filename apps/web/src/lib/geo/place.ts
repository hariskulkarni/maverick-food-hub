/** Shapes and limits shared by the search boxes and the server. Safe in the browser: no parsing here. */

export interface LatLng {
  lat: number;
  lng: number;
}

/** One place to show, as the resolve routes return it. */
export interface Place extends LatLng {
  label: string;
  pincode?: string;
}

export interface ResolveResult {
  status: 'found' | 'not_found' | 'unavailable';
  places: Place[];
  /** The match is an area or a map centre, not the exact spot. */
  approximate: boolean;
  /** Plain words for the person searching, or null when there is nothing to add. */
  message: string | null;
}

/** Pasted links can be long. Address text is held to MAX_ADDRESS_LENGTH. */
export const MAX_PASTE_LENGTH = 2000;
export const MAX_ADDRESS_LENGTH = 500;

/** India's rough bounding box (sanity, not geofencing). */
export function inIndia({ lat, lng }: LatLng): boolean {
  return lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5;
}

/** Google's free universal links: no key and no billing. https://developers.google.com/maps/documentation/urls/get-started */
export const googleMapsUrl = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
export const googleStreetViewUrl = (p: LatLng) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`;
export const googleDirectionsUrl = (p: LatLng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=two-wheeler`;

/** Whether a stored address or branch has a map pin. 0, 0 lies in the ocean: an empty form field once saved as a number. */
export const hasMapPosition = <T extends { latitude: number | null; longitude: number | null }>(a: T): a is T & { latitude: number; longitude: number } =>
  a.latitude != null && a.longitude != null && !(a.latitude === 0 && a.longitude === 0);
