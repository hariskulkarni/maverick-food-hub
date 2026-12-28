import { NextRequest } from 'next/server';
import { autoAssign, RiderAssignError } from '@/server/rider-allocator';
import { requireOwnedOrderForAdmin } from '../../_helpers';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + the order must belong to the caller's restaurant.
  const owned = await requireOwnedOrderForAdmin(id);
  if ('error' in owned) return owned.error;
  let r;
  try {
    r = await autoAssign(id);
  } catch (e) {
    if (e instanceof RiderAssignError) return Response.json({ error: e.message, reason: e.code }, { status: e.status });
    throw e;
  }
  if (!r) {
    return Response.json(
      { error: 'No rider is available right now. Try again or assign manually.', reason: 'no_rider_available' },
      { status: 409 }
    );
  }
  return Response.json(r);
}
