/** What a picker says about its pin. Pure, safe in the browser. */
import type { LatLng } from './place';

const PLUS_CODE_DIGITS = '23456789CFGHJMPQRVWX';

/** Full 10-digit plus code (a square of about 14 m); plus-code.ts reads it back. */
export function encodePlusCode({ lat, lng }: LatLng): string {
  // Cells of 1/8000 degree. Rounding first keeps 0.1 + 0.2 noise from landing in the cell next door.
  const cell = (v: number) => Math.floor(Number((v * 8000).toFixed(4)));
  let a = Math.min(cell(lat + 90), 180 * 8000 - 1);
  let b = cell(lng + 180) % (360 * 8000);
  let code = '';
  for (let i = 0; i < 5; i++) {
    code = PLUS_CODE_DIGITS[a % 20]! + PLUS_CODE_DIGITS[b % 20]! + code;
    a = Math.floor(a / 20);
    b = Math.floor(b / 20);
  }
  return `${code.slice(0, 8)}+${code.slice(8)}`;
}

/** A warning when the device is too unsure of its position to trust the pin. */
export function accuracyNote(metres: number): string | null {
  if (!(metres > 50)) return null;
  const about = metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
  return `This location is only accurate to about ${about}. Move the pin to the exact spot.`;
}

export interface Area {
  postalCode: string;
  city: string;
}

const pinCode = (s: string) => /^[1-9]\d{5}$/.exec(s.replace(/\s/g, ''))?.[0];
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');

/** A warning when the pin and the typed PIN code (or else town) are clearly apart; null when they agree or it cannot be known. */
export function areaNote(pin: Area, typed: Area): string | null {
  const [pinPin, typedPin] = [pinCode(pin.postalCode), pinCode(typed.postalCode)];
  const [pinTown, typedTown] = [plain(pin.city), plain(typed.city)];
  let apart: boolean;
  if (pinPin && typedPin) {
    // The first three digits are the postal district.
    apart = pinPin.slice(0, 3) !== typedPin.slice(0, 3);
  } else {
    // shortcut: a town under two names (Bengaluru, Bangalore) warns too, add a list of names if people complain.
    apart = !!pinTown && !!typedTown && !pinTown.includes(typedTown) && !typedTown.includes(pinTown);
  }
  if (!apart) return null;
  const name = (a: Area, code?: string) => [a.city.trim(), code].filter(Boolean).join(' ');
  return `The pin looks to be in ${name(pin, pinPin)}, but you typed ${name(typed, typedPin)}. Please check that both are right.`;
}
