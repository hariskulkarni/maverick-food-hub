import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { usablePrinter } from '@/server/printers';
import { parseOrJsonError } from '@/server/zod-helpers';

const Body = z.object({ ok: z.boolean(), test: z.boolean().default(false), problem: z.string().trim().max(200).optional() }).strict();

/** POST : how a print went, told by the screen that printed. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await usablePrinter((await params).id);
  if (u instanceof Response) return u;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const now = new Date();
  await prisma.printer.update({
    where: { id: u.printer.id },
    data: {
      // A network printer reports itself.
      ...(u.printer.kind === 'NETWORK' ? {} : { lastProblem: body.ok ? null : body.problem ?? 'The last print failed', ...(body.ok ? { lastSeenAt: now } : {}) }),
      ...(body.test && u.manage ? { lastTestAt: now, lastTestOk: body.ok } : {}),
    },
  });
  return Response.json({ ok: true });
}
