import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { unauthenticated, forbidden } from '@/server/api-auth';
import { accessibleSet } from '@/server/tenancy';
import { Role } from '@prisma/client';
import { assignRider, RiderAssignError } from '@/server/rider-allocator';
import { testIsolationAllows } from '@/server/rider-sourcing';

const notFound = () => Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });

const Body = z.object({ riderId: z.string(), reason: z.string().max(500).optional() });

/**
 * Reassign an in-flight order from its current rider to a new one.
 *
 * Auth: SUPER_ADMIN may reassign any order; ADMIN may only reassign orders
 * for branches inside their own restaurant.
 *
 * The hand-over itself is assignRider().
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) return unauthenticated();
  const role = session.user.role;
  if (role !== Role.SUPER_ADMIN && role !== Role.ADMIN) {
    return forbidden('Only ops admins can reassign orders.');
  }

  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const body = input.data;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { branch: { select: { restaurantId: true } }, assignment: true, customer: { select: { isTestAccount: true } } }
  });
  if (!order) return notFound();

  // Tenancy: restaurant admin must belong to the order's restaurant.
  if (role === Role.ADMIN) {
    // Membership-aware: a KITCHEN grant on this restaurant may not reassign riders.
    const access = (await accessibleSet(session.user.id)).get(order.branch.restaurantId);
    // Another restaurant's order answers exactly like an unknown id.
    if (!access) return notFound();
    if (access.role !== Role.ADMIN) return forbidden('Only a restaurant admin can do that.');
  }

  // Bail if the order is already delivered/cancelled — nothing to reassign.
  const TERMINAL = new Set([
    'DELIVERED', 'CANCELLED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_RESTAURANT',
    'CANCELLED_BY_ADMIN', 'REFUND_PENDING', 'REFUND_INITIATED', 'REFUNDED',
    'DELIVERY_FAILED', 'PAYMENT_FAILED'
  ]);
  if (TERMINAL.has(order.status)) {
    return Response.json(
      { error: 'This order is already finished or cancelled — nothing to reassign.', reason: 'terminal_state' },
      { status: 409 }
    );
  }

  if (order.assignment && order.assignment.riderId === body.riderId) {
    return Response.json(
      { error: 'That rider already has this order.', reason: 'already_assigned' },
      { status: 409 }
    );
  }

  // Sanity-check the target rider — must exist and be online.
  const target = await prisma.riderProfile.findUnique({
    where: { id: body.riderId },
    include: { user: { select: { isTestAccount: true } } },
  });
  if (!target) {
    return Response.json({ error: 'Rider not found.', reason: 'rider_not_found' }, { status: 404 });
  }
  // Pre-launch test isolation (rider-sourcing.testIsolationAllows): never hand a
  // real order to a test rider, or a test order to a real rider.
  if (!testIsolationAllows(target.user.isTestAccount, order)) {
    return Response.json(
      { error: 'Test riders can only take test orders, and real riders only real orders.', reason: 'test_isolation' },
      { status: 409 }
    );
  }
  if (!target.isOnline) {
    return Response.json(
      { error: 'That rider is offline — pick another or wait until they come online.', reason: 'rider_offline' },
      { status: 409 }
    );
  }

  // assignRider checks the rider (approval, KYC, capacity, cash limit), frees the old rider's slot, resets the
  // pay and the code attempts, and moves the cash record to the new rider.
  try {
    const a = await assignRider(id, body.riderId, { allowInFlight: true, actorId: session.user.id, via: 'reassign' });
    await prisma.riderAssignment.update({ where: { id: a.id }, data: { notes: body.reason ?? 'Reassigned by ops' } });
    return Response.json({ id: a.id, riderId: a.riderId, status: a.status });
  } catch (e) {
    if (e instanceof RiderAssignError) return Response.json({ error: e.message, reason: e.code }, { status: e.status });
    throw e;
  }
}
