import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { applyChanges, describeChanges, diffMenus, findInUse, loadMenu, menuAction, planUndo, snapshotCutoff, type Change, type Menu } from '@/server/menu-history';
import { menuMasterState } from '@/server/novaryq/menu-master';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../../_tenant';
import { withBranch } from '../../import/_helpers';

type Tx = Parameters<typeof findInUse>[0];
type Params = { params: Promise<{ id: string }> };

async function plan(tx: Tx, restaurantId: string, menu: Menu, saved: Change[]) {
  const novaryq = await menuMasterState(restaurantId);
  const linked = new Set([...menu.novaryqLink.values()].map((l) => l.menuItemId as string));
  const undo = planUndo(menu, saved, await findInUse(tx, saved), novaryq.on ? { ids: linked, priceIsOurs: novaryq.allowPriceOverride } : undefined);
  const entries = describeChanges(menu, undo.next).map((e) => ({ ...e, edited: undo.edited.has(e.id) }));
  return { ...undo, entries, editedCount: entries.filter((e) => e.edited).length };
}

const find = (id: string, branchId: string) => prisma.menuSnapshot.findFirst({ where: { id, branchId, createdAt: { gte: snapshotCutoff() } } });
const GONE = 'That change can no longer be undone. Changes are kept for 30 days, and only the last 20.';

/** GET /api/admin/menu/history/[id]?branchId=… : what undoing it would change. */
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params;
  return withBranch(req.nextUrl.searchParams.get('branchId'), async ({ branchId, restaurantId }) => {
    const saved = await find(id, branchId);
    if (!saved) return Response.json({ error: GONE, reason: 'not_found' }, { status: 404 });
    const { entries, notes, editedCount } = await plan(prisma, restaurantId, await loadMenu(branchId), saved.data as unknown as Change[]);
    return Response.json({ summary: saved.summary, entries, notes, editedCount });
  });
}

const Body = z.object({ branchId: z.string().min(1), /** From the preview. */ editedCount: z.number().int().min(0) }).strict();

/** POST /api/admin/menu/history/[id] : undo it. The undo is saved like any other change, so it can be undone too. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const saved = await find(id, branchId);
    if (!saved) return notFound('Change');
    const summary = `Undid: ${saved.summary.replace(/^(Undid: )+/, '')}`;
    const count = await menuAction({ branchIds: [branchId], action: 'undo', actorId, summary }, async (tx, menus) => {
      const menu = menus.get(branchId)!;
      const undo = await plan(tx, restaurantId, menu, saved.data as unknown as Change[]);
      if (undo.editedCount > body.editedCount) {
        throw Response.json({ error: 'Someone changed these dishes just now. Look at the changes again. Nothing was undone.', reason: 'preview_changed' }, { status: 409 });
      }
      await applyChanges(tx, diffMenus(menu, undo.next));
      return undo.entries.length;
    });
    await audit('menu.bulk_change', { actorId, restaurantId, entityType: 'Branch', entityId: branchId, after: { summary, count } });
    return Response.json({ count });
  });
}
