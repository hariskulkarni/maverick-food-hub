/**
 * Public signup forms, before the body is validated: a burst and a daily limit
 * per network, and a decoy field (`faxNumber`) that people never see but form
 * bots fill in. Returns the body, or the response to send.
 */
import { rateLimit } from './rate-limit';

export async function signupBody(req: Request, name: string): Promise<{ body: unknown } | Response> {
  // The day limit leaves room for many people behind one mobile-network address.
  for (const [suffix, limit, windowMs] of [['', 5, 600_000], ['-day', 40, 86_400_000]] as const) {
    const rl = await rateLimit(req, { name: name + suffix, limit, windowMs });
    if (!rl.ok) return rl.response;
  }
  const body = (await req.json().catch(() => null)) as { faxNumber?: unknown } | null;
  // Said out loud, so a person whose browser filled the hidden field is not left waiting.
  if (body?.faxNumber) return Response.json({ error: 'We could not accept this form. Reload the page and fill it in without autofill.', reason: 'bad_body' }, { status: 400 });
  return { body };
}
