import { NextRequest } from 'next/server';
import { eligibleRiders } from '@/server/eligible-riders';
import { requireOwnedOrderForAdmin } from '../../_helpers';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // C12: role gate + the order must belong to the caller's restaurant.
  const owned = await requireOwnedOrderForAdmin(id);
  if ('error' in owned) return owned.error;
  return Response.json(await eligibleRiders(id));
}
