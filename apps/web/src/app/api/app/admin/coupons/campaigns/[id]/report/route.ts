/** GET ?range=7d|30d|90d: the report of one coupon campaign for the staff app. Phone numbers are masked, as on the website's page. */
import { NextRequest } from 'next/server';
import { loadCampaignReport, readRange } from '@/server/coupon-campaigns';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const report = await loadCampaignReport(restaurant.id, (await params).id, readRange(new URL(req.url).searchParams.get('range')));
  if (!report) return Response.json({ error: 'Campaign not found', reason: 'not_found' }, { status: 404 });
  return Response.json(report, { headers: { 'Cache-Control': 'no-store' } });
}
