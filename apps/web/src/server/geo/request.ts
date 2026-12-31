/** Checks shared by the map routes: what may be sent, and how often. */
import { z } from 'zod';
import { rateLimit } from '@/server/http/rate-limit';
import { inIndia } from '@/lib/geo/place';

const WINDOW_MS = 60_000;

const Point = z.object({ lat: z.number(), lng: z.number() }).refine(inIndia, 'Outside India');
export { Point as IndiaPoint };

/** ?lat=&lng= as a place in India, or null. */
export function pointFrom(q: URLSearchParams) {
  const read = (key: string) => (q.get(key)?.trim() ? Number(q.get(key)) : NaN);
  return Point.safeParse({ lat: read('lat'), lng: read('lng') }).data ?? null;
}

/** The 429 to return, or null. Phones on one mobile network share an IP, so signed-in people get three times the limit there. */
export async function tooMany(req: Request, name: string, userId: string | null, limit: number): Promise<Response | null> {
  const byIp = await rateLimit(req, { name: userId ? name : `${name}-guest`, limit: userId ? limit * 3 : limit, windowMs: WINDOW_MS });
  if (!byIp.ok) return byIp.response;
  if (!userId) return null;
  const byUser = await rateLimit(req, { name: `${name}-user`, key: userId, ignoreIp: true, limit, windowMs: WINDOW_MS });
  return byUser.ok ? null : byUser.response;
}

/** Locations are private: no shared cache may keep them. */
export const privateJson = (body: unknown) => Response.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
