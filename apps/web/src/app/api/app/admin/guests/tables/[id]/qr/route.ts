/** POST /api/app/admin/guests/tables/[id]/qr: the QR code of a table, made the first time somebody asks for it. */
import { auth } from '@/server/auth';
import { tableQr } from '@/server/guest-pages';
import { tenantAdminOrError } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const user = (await auth())?.user;
  const found = await tableQr(restaurant.id, (await params).id, { id: user?.id, role: user?.role });
  if (!found) return Response.json({ error: 'This table was not found or is switched off.' }, { status: 404 });
  return Response.json(found, { headers: { 'Cache-Control': 'no-store' } });
}
