/**
 * DELETE /api/admin/dedicated-riders/[id]   { cashReceived?: true, amount?: number }
 *
 * Un-dedicates a rider from this restaurant — sets riderType back to FLEET
 * and clears dedicatedRestaurantId. The rider returns to the platform-wide
 * pool and is told. Tenant-gated: 404 if the rider isn't dedicated to THIS
 * restaurant.
 *
 * 409 cash_delivery: a cash order is on the way.
 * 409 cash_open { amount }: the rider holds this much cash of the restaurant. An
 * admin who has received it sends cashReceived with exactly this amount; another
 * amount gets the same answer with the right one.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { money } from '@/lib/utils';
import { endDedicated } from '@/server/dedicated-request';
import { requestMeta } from '@/server/http/client-ip';
import { requireRestaurant } from '@/server/tenancy';
import { requireRestaurantAdminApi } from '@/server/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Nothing in the body: the rider holds no cash.
const Body = z.union([z.object({ cashReceived: z.literal(true), amount: z.number().positive() }), z.object({ cashReceived: z.undefined().optional() })]);

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const restaurant = await requireRestaurant();
  const { id } = await params;
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'Confirm the cash with its amount.', reason: 'bad_request' }, { status: 400 });

  const end = await endDedicated(
    id,
    restaurant,
    body.data.cashReceived && { amount: body.data.amount, by: { id: gate.user.id, role: gate.user.role }, meta: requestMeta(req.headers) }
  );
  if ('ok' in end) return Response.json({ ok: true });
  if (end.refused === 'gone') return Response.json({ error: 'Rider not found', reason: 'not_found' }, { status: 404 });
  if (end.refused === 'delivering') {
    return Response.json(
      { error: 'This rider is delivering a cash order of your restaurant now and will take cash for it. Wait until the delivery is finished, then remove the rider.', reason: 'cash_delivery' },
      { status: 409 }
    );
  }
  return Response.json(
    { error: `This rider has ${money(end.amount, { decimal: true })} in cash from your orders. Take the cash and confirm it, then remove the rider.`, reason: 'cash_open', amount: end.amount },
    { status: 409 }
  );
}
