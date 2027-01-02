import { NextRequest } from 'next/server';
import { parseKitchenSettings } from '@/lib/kitchen-settings';
import { sampleTicketHtml } from '@/server/storefront-page';
import { tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** POST /api/app/admin/storefront/ticket { ticket } : a sample kitchen ticket with these settings. Saves nothing. */
export async function POST(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const body = (await req.json().catch(() => null)) as { ticket?: unknown } | null;
  return Response.json({ html: sampleTicketHtml(restaurant.name, parseKitchenSettings({ ticket: body?.ticket }).ticket) }, { headers: { 'Cache-Control': 'no-store' } });
}
