/** Rules of the website's reservations page. Pure. */
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'SEATED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
export type BookingAction = 'confirm' | 'deposit' | 'seat' | 'complete' | 'noshow' | 'cancel';
export interface Booking {
  id: string; code: string; partySize: number; reservedAt: string; durationMin: number; status: BookingStatus; depositAmount: number; depositPaid: boolean; discountPct: number;
  customerNotes: string | null; branch: { name: string }; table: { id: string; name: string; capacity: number } | null; customer: { name: string | null; phone: string | null } | null;
}

/** What the website offers for a booking, the usual next step first. */
export function bookingActions(b: Pick<Booking, 'status' | 'depositPaid' | 'depositAmount'>): BookingAction[] {
  const waiting = b.status === 'PENDING' || b.status === 'CONFIRMED';
  const out: BookingAction[] = [];
  if (b.status === 'PENDING') out.push('confirm');
  if (waiting) out.push('seat');
  if (b.status === 'SEATED') out.push('complete');
  if (!b.depositPaid && b.depositAmount > 0 && (waiting || b.status === 'SEATED')) out.push('deposit');
  if (waiting) out.push('noshow');
  if (waiting || b.status === 'SEATED') out.push('cancel');
  return out;
}
