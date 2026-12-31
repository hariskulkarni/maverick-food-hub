/** Open Location Code ("plus code") decoding, done locally. Spec: https://github.com/google/open-location-code */

const ALPHABET = '23456789CFGHJMPQRVWX';
const FIRST_PAIR_DEG = 20;

/** Centre of a full code such as "7J4VXHVM+2Q". The caller has already matched the pattern. */
export function decodePlusCode(code: string): { lat: number; lng: number } {
  const digits = [...code.toUpperCase().replace('+', '')].map((c) => ALPHABET.indexOf(c));
  let lat = -90;
  let lng = -180;
  let latSize = FIRST_PAIR_DEG * 20;
  let lngSize = latSize;
  for (let i = 0; i + 1 < Math.min(digits.length, 10); i += 2) {
    latSize /= 20;
    lngSize /= 20;
    lat += digits[i]! * latSize;
    lng += digits[i + 1]! * lngSize;
  }
  // The 11th digit splits the cell into 5 rows and 4 columns.
  if (digits.length > 10) {
    latSize /= 5;
    lngSize /= 4;
    lat += Math.floor(digits[10]! / 4) * latSize;
    lng += (digits[10]! % 4) * lngSize;
  }
  return { lat: lat + latSize / 2, lng: lng + lngSize / 2 };
}

/** Full position of a short code ("XHVM+2Q", 4 or 6 digits before the plus) nearest to `ref`. */
export function recoverPlusCode(short: string, ref: { lat: number; lng: number }): { lat: number; lng: number } {
  const missing = 8 - short.indexOf('+');
  let prefix = '';
  let lat = ref.lat + 90;
  let lng = ref.lng + 180;
  let size = FIRST_PAIR_DEG;
  for (let i = 0; i < missing; i += 2) {
    prefix += ALPHABET[Math.floor(lat / size)]! + ALPHABET[Math.floor(lng / size)]!;
    lat %= size;
    lng %= size;
    size /= 20;
  }
  const cell = size * 20;
  const p = decodePlusCode(prefix + short);
  // The nearest match can sit in the neighbouring cell.
  const nearest = (v: number, r: number) => (v - r > cell / 2 ? v - cell : r - v > cell / 2 ? v + cell : v);
  return { lat: nearest(p.lat, ref.lat), lng: nearest(p.lng, ref.lng) };
}
