/**
 * The one phone normaliser for login, OTP and account lookup (pure, no I/O).
 * Canonical form is E.164 for an Indian mobile: "+91" + 10 digits.
 */

/** "98765 43210", "+91 98765-43210", "919876543210", "09876543210" → "+919876543210"; anything else → null. */
export function toIndianMobileE164(raw: string | null | undefined): string | null {
  const m = /^(?:0|(?:00)?91)?([6-9]\d{9})$/.exec(String(raw ?? '').replace(/\D/g, ''));
  return m ? `+91${m[1]}` : null;
}

/** Other spellings of the same number that older accounts were stored under. */
export function legacyPhoneForms(raw: string): string[] {
  const e164 = toIndianMobileE164(raw);
  if (!e164) return [raw];
  const n = e164.slice(3);
  const spaced = `${n.slice(0, 5)} ${n.slice(5)}`;
  return [...new Set([n, `91${n}`, `0${n}`, `+91 ${n}`, `+91-${n}`, `+91 ${spaced}`, spaced, raw])].filter((f) => f !== e164);
}

/** Log-safe phone: only the last two digits are readable. */
export function maskPhone(phone: string | null | undefined): string {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d ? `***${d.slice(-2)}` : '(none)';
}
