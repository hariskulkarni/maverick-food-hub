/** POST /api/geo/nearby { lat, lng } -> { places }: named places near a pin, nearest first. A body, so the exact pin stays out of access logs. Our own Photon only; open to guests like geo/resolve. */
import { auth } from '@/server/rider-auth';
import { nearbyLandmarks, ownPhotonUrl } from '@/server/geo/autocomplete';
import { IndiaPoint, privateJson, tooMany } from '@/server/geo/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!ownPhotonUrl()) return privateJson({ places: [] });
  const session = await auth();
  const limited = await tooMany(req, 'geo-nearby', session?.user?.id ?? null, 30);
  if (limited) return limited;
  const at = IndiaPoint.safeParse(await req.json().catch(() => null));
  if (!at.success) return Response.json({ error: 'Send a place in India.' }, { status: 400 });
  return privateJson({ places: await nearbyLandmarks(at.data).catch(() => []) });
}
