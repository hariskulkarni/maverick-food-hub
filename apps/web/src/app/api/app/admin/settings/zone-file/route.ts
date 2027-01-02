import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { MAX_ZONE_FILE_BYTES, readZoneFile } from '@/lib/geo/zone-file';
import { rateLimit } from '@/server/http/rate-limit';
import { tenantAdminOrError } from '@/server/tenancy';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

const Body = z.object({ text: z.string().min(1, 'This file is empty.').max(MAX_ZONE_FILE_BYTES, 'The file is too large. 1 MB is the limit.') });

/** POST /api/app/admin/settings/zone-file : the areas in a GeoJSON or KML file. Saves nothing; the website reads the file in the browser. */
export async function POST(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const rl = await rateLimit(req, { name: 'app-zone-file', limit: 20, windowMs: 600_000, key: restaurant.id });
  if (!rl.ok) return rl.response;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  try {
    return Response.json(readZoneFile(body.text), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: (e as Error).message, reason: 'bad_file' }, { status: 400 });
  }
}
