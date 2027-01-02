/** GET: the filtered order list of /platform/orders, for the staff app. `take` grows as the person scrolls. */
import { NextRequest } from 'next/server';
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPlatformOrders, MAX_ORDERS } from '@/server/platform-orders';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireCapabilityApi('ops:read');
  if (gate instanceof Response) return gate;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const take = Math.min(MAX_ORDERS, Math.max(1, Math.trunc(Number(sp.take)) || 30));
  const { filters: _, ...list } = await loadPlatformOrders(sp, take);
  return Response.json({ ...list, max: MAX_ORDERS }, { headers: { 'Cache-Control': 'no-store' } });
}
