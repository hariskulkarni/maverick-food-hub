/** GET /api/geo/suggest?q=&lat=&lng= -> { enabled, places }: suggestions while typing. Our own Photon only; open to guests like geo/resolve. */
import { auth } from '@/server/rider-auth';
import { ownPhotonUrl, suggest } from '@/server/geo/autocomplete';
import { pointFrom, privateJson, tooMany } from '@/server/geo/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!ownPhotonUrl()) return privateJson({ enabled: false, places: [] });
  const session = await auth();
  const limited = await tooMany(req, 'geo-suggest', session?.user?.id ?? null, 60);
  if (limited) return limited;
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim();
  if (q.length < 2 || q.length > 100) return privateJson({ enabled: true, places: [] });
  // A slow search is no reason for an error while somebody types.
  return privateJson({ enabled: true, places: await suggest(q, pointFrom(params) ?? undefined).catch(() => []) });
}
