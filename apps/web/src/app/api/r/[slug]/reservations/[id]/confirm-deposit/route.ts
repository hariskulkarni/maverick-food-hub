/**
 * POST /api/r/[slug]/reservations/[id]/confirm-deposit
 *
 * Completes an ONLINE reservation deposit: the booking POST opened a gateway order and left the
 * reservation PENDING. A deposit is never marked collected without a real, verified payment.
 *
 * PhonePe: no browser signature exists; the deposit is confirmed only when the Order Status API
 * reports the deposit's merchantOrderId CAPTURED for the deposit amount (202 while pending).
 *
 * Razorpay: deposits are off, see the booking route.
 *
 * Mock provider (dev / no gateway): verification is skipped and
 * the reservation is confirmed directly, matching the order flow's
 * confirm-mock-payment path. The bypass is keyed off the resolved provider's
 * name — never off client input — so it can't be abused against a live gateway.
 */
import { NextRequest } from 'next/server';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { Role, ReservationStatus } from '@prisma/client';
import { paymentProvider } from '@/server/payments';
import { phonepeProvider, resolvePhonePeConfig } from '@/server/payments/phonepe';
import { confirmReservation } from '@/server/reservations';
import { pushNewBookingToStaff } from '@/server/push/staff-orders';
import { serializeReservation } from '../../_helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> }
) {
  const { id } = await params;

  const session = await auth();
  if (!session?.user || session.user.role !== Role.CUSTOMER) {
    return Response.json({ error: 'Sign in to confirm your reservation' }, { status: 401 });
  }

  const reservation = await prisma.reservation.findUnique({
    where: { id },
    select: {
      id: true,
      customerId: true,
      status: true,
      depositPaid: true,
      depositProviderOrderId: true,
      depositAmount: true,
      branch: { select: { restaurantId: true } },
    },
  });
  if (!reservation || reservation.customerId !== session.user.id) {
    return Response.json({ error: 'Reservation not found' }, { status: 404 });
  }

  const respond = async (status: number) => {
    const withTable = await prisma.reservation.findUniqueOrThrow({
      where: { id },
      include: { table: { select: { name: true } } },
    });
    return Response.json({ reservation: serializeReservation(withTable) }, { status });
  };

  const confirmPaid = async (ref: string) => {
    try {
      await confirmReservation(id, ref, { paid: true });
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 409 });
    }
    void pushNewBookingToStaff(id);
    return respond(200);
  };

  // Idempotent: already paid → just return the current state.
  if (reservation.depositPaid) return respond(200);

  if (
    reservation.status !== ReservationStatus.PENDING &&
    reservation.status !== ReservationStatus.CONFIRMED
  ) {
    return Response.json(
      { error: `Reservation cannot be confirmed from status ${reservation.status}` },
      { status: 409 }
    );
  }

  // Only PhonePe opens deposits online, so an open one is asked about there even if new payments now use Razorpay.
  const phonePe = reservation.depositProviderOrderId ? await resolvePhonePeConfig(reservation.branch.restaurantId) : null;
  const provider = phonePe ? phonepeProvider(phonePe) : await paymentProvider(reservation.branch.restaurantId);

  // Mock provider: confirm directly (no real gateway). Decided by provider name,
  // not by any client-supplied flag.
  if (provider.name === 'mock') {
    return confirmPaid('mock');
  }

  if (!reservation.depositProviderOrderId) {
    return Response.json({ error: 'No pending deposit for this reservation' }, { status: 400 });
  }

  // P1-11 PhonePe: nothing signable comes back to the browser. Ask PhonePe's Order Status API about
  // the exact merchantOrderId we created; only a CAPTURED answer for the deposit amount confirms.
  if (provider.name === 'phonepe') {
    const v = await provider.verifyPayment({ merchantOrderId: reservation.depositProviderOrderId });
    if (v.ok && v.status === 'CAPTURED') {
      if (typeof v.amount === 'number' && Math.round(v.amount * 100) !== Math.round(Number(reservation.depositAmount) * 100)) {
        return Response.json({ error: 'Deposit amount mismatch. Please contact the restaurant.' }, { status: 409 });
      }
      return confirmPaid(v.providerPaymentId ?? reservation.depositProviderOrderId);
    }
    if (v.status === 'PENDING' || v.status === 'UNKNOWN' || !v.status) {
      return Response.json({ pending: true, error: 'Your deposit payment is still being confirmed.' }, { status: 202 });
    }
    return Response.json({ error: v.error || 'Deposit payment failed' }, { status: 400 });
  }

  // Razorpay deposits are not taken (see the booking route), so there is nothing here to confirm.
  return Response.json({ error: 'This deposit cannot be confirmed online. Please contact the restaurant.' }, { status: 409 });
}
