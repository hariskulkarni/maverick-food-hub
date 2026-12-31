import type { BugReportKey } from '@prisma/client';
import { bugKeyFromHeader } from '@/server/bug-reports';
import { rateLimit } from '@/server/http/rate-limit';

/** The only way in for a script: a live key, or the 401/429 to return. */
export async function requireBugKey(req: Request): Promise<BugReportKey | Response> {
  const rl = await rateLimit(req, { name: 'bug-export', limit: 240, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  return (await bugKeyFromHeader(req.headers.get('authorization')))
    ?? Response.json({ error: 'This key is not valid. It may be revoked or expired.' }, { status: 401 });
}
