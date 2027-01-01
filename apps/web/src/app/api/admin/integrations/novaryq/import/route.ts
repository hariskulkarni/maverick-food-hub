/** POST /api/admin/integrations/novaryq/import { branchId, want?: 'preview', answers?, check? } — import the linked location's Novaryq menu and link every item, or show what that would do. */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { adminError, novaryqAdminGate } from '@/server/novaryq/admin';
import { importNovaryqMenu, previewNovaryqMenu } from '@/server/novaryq/menu';
import { prisma } from '@/server/db';
import { importRefusal, ReviewFields } from '@/server/menu-review';

export const dynamic = 'force-dynamic';

const Body = z.object({ branchId: z.string().min(1).max(64), ...ReviewFields });

export async function POST(req: NextRequest) {
  const ctx = await novaryqAdminGate({ write: true }, req.nextUrl.searchParams.get('restaurantId'));
  if (ctx instanceof Response) return ctx;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'branchId is required.' }, { status: 400 });
  const branch = await prisma.branch.findFirst({ where: { id: parsed.data.branchId, restaurantId: ctx.restaurantId }, select: { id: true, name: true } });
  if (!branch) return Response.json({ error: 'Branch not found' }, { status: 404 });
  try {
    const { want, answers, check } = parsed.data;
    if (want) return Response.json({ ...(await previewNovaryqMenu(ctx.restaurantId, branch.id, answers)), branch });
    const result = await importNovaryqMenu(ctx.restaurantId, branch.id, { ask: true, answers, check, actorId: ctx.userId });
    await audit('integration.novaryq.import', { actorId: ctx.userId, restaurantId: ctx.restaurantId, entityType: 'Branch', entityId: branch.id, after: result });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return importRefusal(e) ?? adminError(e);
  }
}
