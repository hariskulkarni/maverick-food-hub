/** Shared body of the two "find this place" routes; each route does its own sign-in check. */
import { z } from 'zod';
import { rateLimit } from '@/server/http/rate-limit';
import { MAX_PASTE_LENGTH } from '@/lib/geo/place';
import { resolveLocation } from './resolve-location';

const Body = z.object({
  text: z.string().trim().min(1).max(MAX_PASTE_LENGTH),
  near: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional().catch(undefined) // only a hint, never a reason to refuse
});

const WINDOW_MS = 60_000;

/** `userId` is null for a guest. Phones on one mobile network share an IP, so signed-in people get a wider IP limit. */
export async function handleResolve(req: Request, userId: string | null): Promise<Response> {
  const byIp = await rateLimit(req, { name: userId ? 'geo-resolve' : 'geo-resolve-guest', limit: userId ? 90 : 20, windowMs: WINDOW_MS });
  if (!byIp.ok) return byIp.response;
  if (userId) {
    const byUser = await rateLimit(req, { name: 'geo-resolve-user', key: userId, ignoreIp: true, limit: 30, windowMs: WINDOW_MS });
    if (!byUser.ok) return byUser.response;
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Paste only the address, the map link or the coordinates.' }, { status: 400 });
  return Response.json(await resolveLocation(parsed.data.text, parsed.data.near), { headers: { 'Cache-Control': 'no-store' } });
}
