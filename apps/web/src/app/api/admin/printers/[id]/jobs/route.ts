import { NextRequest } from 'next/server';
import { rateLimit } from '@/server/http/rate-limit';
import { networkAnswering } from '@/lib/printers';
import { NewJob, addJob, usablePrinter } from '@/server/printers';
import { parseOrJsonError } from '@/server/zod-helpers';

/** POST : puts a drawn ticket in a network printer's queue. Kitchen staff may do this too. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await usablePrinter((await params).id);
  if (u instanceof Response) return u;
  if (u.printer.kind !== 'NETWORK') return Response.json({ error: 'This printer is not a network printer.', reason: 'invalid' }, { status: 400 });
  const rl = await rateLimit(req, { name: 'print-jobs', limit: 120, windowMs: 60_000, key: u.userId, ignoreIp: true });
  if (!rl.ok) return rl.response;
  const body = parseOrJsonError(NewJob, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const added = await addJob(u.printer.id, body);
  if (added === null) return Response.json({ error: 'The ticket did not arrive complete. Try again.', reason: 'invalid' }, { status: 400 });
  // The screen warns when nobody is there to fetch it.
  return Response.json({ added, answering: networkAnswering(u.printer.lastSeenAt, Date.now()) });
}
