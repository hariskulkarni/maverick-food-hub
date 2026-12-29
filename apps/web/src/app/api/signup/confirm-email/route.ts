/** POST /api/signup/confirm-email  { token, mine } — the mailbox owner's answer (server/auth/email-confirmation.ts). */
import { z } from 'zod';
import { rateLimit } from '@/server/http/rate-limit';
import { requestMeta } from '@/server/http/client-ip';
import { answerConfirmLink } from '@/server/auth/email-confirmation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ token: z.string().min(1).max(200), mine: z.boolean() });

export async function POST(req: Request) {
  const rl = await rateLimit(req, { name: 'confirm-email', limit: 10, windowMs: 900_000 });
  if (!rl.ok) return rl.response;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ result: 'invalid' }, { status: 400 });
  const result = await answerConfirmLink(body.data.token, body.data.mine, requestMeta(req.headers));
  return Response.json({ result }, { status: result === 'invalid' ? 400 : result === 'live' ? 409 : 200 });
}
