/** GET: the restaurants of /platform/restaurants for the staff app. */
import { NextRequest } from 'next/server';
import { requireCapabilityApi } from '@/server/api-auth';
import { loadPlatformRestaurants } from '@/server/platform-restaurants';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireCapabilityApi('restaurants:read');
  if (gate instanceof Response) return gate;
  const sp = new URL(req.url).searchParams;
  const { restaurants, counts } = await loadPlatformRestaurants({ status: (sp.get('status') ?? '').toUpperCase(), q: sp.get('q') ?? '' });
  return Response.json({ restaurants, counts }, { headers: { 'Cache-Control': 'no-store' } });
}
