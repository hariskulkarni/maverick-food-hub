import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { managedPrinter } from '@/app/api/admin/printers/_manage';
import { DOTS, MAX_DOTS_HIGH, networkAnswering, packBits, type Paper } from '@/lib/printers';
import { testTicketHtml } from '@/lib/test-ticket';
import { rateLimit } from '@/server/http/rate-limit';
import { addJob } from '@/server/printers';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };
const Body = z.object({ png: z.string().min(20).max(1_500_000).regex(/^[A-Za-z0-9+/]+=*$/) }).strict();

/** GET : the page that "Print a test" prints, for the print window of the phone. */
export async function GET(_req: Request, { params }: Ctx) {
  const u = await managedPrinter((await params).id);
  if (u instanceof Response) return u;
  return Response.json({ html: testTicketHtml({ name: u.printer.name, paper: u.printer.paper as Paper }, false) }, NO_STORE);
}

/** POST { png } : a test ticket drawn by the phone, as dots in the queue of a network printer. A browser makes the dots itself, the app cannot. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const u = await managedPrinter((await params).id);
  if (u instanceof Response) return u;
  const { paper } = u.printer;
  if (u.printer.kind !== 'NETWORK' || (paper !== '58' && paper !== '80')) return Response.json({ error: 'This printer is not a network printer.', reason: 'invalid' }, { status: 400 });
  const rl = await rateLimit(req, { name: 'print-jobs', limit: 120, windowMs: 60_000, key: u.userId, ignoreIp: true });
  if (!rl.ok) return rl.response;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const drawn = await sharp(Buffer.from(body.png, 'base64'), { limitInputPixels: DOTS['80'] * MAX_DOTS_HIGH })
    .resize({ width: DOTS[paper] }).flatten({ background: '#fff' }).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!drawn || drawn.info.height > MAX_DOTS_HIGH) return Response.json({ error: 'The ticket did not arrive complete. Try again.', reason: 'invalid' }, { status: 400 });
  const { width, height } = drawn.info;
  await addJob(u.printer.id, { title: 'Test', width: width as 384 | 576, height, bits: Buffer.from(packBits(drawn.data, width, height)).toString('base64') });
  return Response.json({ answering: networkAnswering(u.printer.lastSeenAt, Date.now()) }, NO_STORE);
}
