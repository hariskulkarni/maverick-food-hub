/** GET: the poster of one coupon campaign, with its QR code, for the staff app. */
import { NextRequest } from 'next/server';
import { loadCampaignPoster } from '@/server/coupon-campaigns';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const poster = await loadCampaignPoster(restaurant, (await params).id);
  if (!poster) return Response.json({ error: 'Campaign not found', reason: 'not_found' }, { status: 404 });
  return Response.json(poster, { headers: { 'Cache-Control': 'no-store' } });
}
