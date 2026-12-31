/** What every phone order route does around its one call. */
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { rateLimit } from './http/rate-limit';
import { PhoneOrderError } from './phone-orders';
import { phoneOrderStaff, type PhoneOrderStaff } from './tenancy';
import { parseOrJsonError } from './zod-helpers';

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };

async function answer(run: () => Promise<unknown>): Promise<Response> {
  try {
    const out = await run();
    return out instanceof Response ? out : Response.json(out, NO_STORE);
  } catch (e) {
    if (e instanceof PhoneOrderError) return Response.json({ ok: false, error: e.message, reason: e.reason, phoneOrder: e.phoneOrder }, { status: e.status, ...NO_STORE });
    throw e;
  }
}

/**
 * For people who may take phone orders. `limit` is per person and minute. The restaurant is named by `restaurantId`,
 * in the body or, on GET, in the address; `run` gets the body as it was sent, still to be checked.
 */
export async function staffRoute(req: NextRequest, name: string, limit: number, run: (staff: PhoneOrderStaff, body: unknown) => Promise<unknown>): Promise<Response> {
  const body: unknown = req.method === 'GET' ? null : await req.json().catch(() => null);
  const named = req.method === 'GET' ? new URL(req.url).searchParams.get('restaurantId') : (body as { restaurantId?: unknown } | null)?.restaurantId;
  const staff = await phoneOrderStaff(typeof named === 'string' ? named : null);
  if (staff instanceof Response) return staff;
  const rl = await rateLimit(req, { name: `phone-orders-${name}`, limit, windowMs: 60_000, key: staff.userId, ignoreIp: true });
  if (!rl.ok) return rl.response;
  return answer(() => run(staff, body));
}

/** For whoever holds a payment link. The secret is in the body, so it is in no access log. */
export async function linkRoute<S extends z.ZodRawShape>(
  req: NextRequest, name: string, limit: number, shape: S, run: (body: z.infer<z.ZodObject<S & { t: z.ZodString }>>) => Promise<unknown>,
): Promise<Response> {
  const rl = await rateLimit(req, { name: `pay-link-${name}`, limit, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const body = parseOrJsonError(z.object({ ...shape, t: z.string().max(100) }), await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return answer(() => run(body as never));
}
