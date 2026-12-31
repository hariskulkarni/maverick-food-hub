/** POST /api/rider/places/address { lat, lng } -> { label }: the address nearest to a point the rider marked, or null. A body, so the point stays out of access logs. */
import { auth } from '@/server/rider-auth';
import { reverseGeocode } from '@/server/geocoding';
import { IndiaPoint, privateJson, tooMany } from '@/server/geo/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const limited = await tooMany(req, 'rider-address', session.user.id, 10);
  if (limited) return limited;
  const point = IndiaPoint.safeParse(await req.json().catch(() => null));
  if (!point.success) return Response.json({ error: 'Choose a place in India.' }, { status: 400 });
  const { line1, city, postalCode } = await reverseGeocode(point.data.lat, point.data.lng);
  return privateJson({ label: [line1, city, postalCode].filter(Boolean).join(', ') || null });
}
