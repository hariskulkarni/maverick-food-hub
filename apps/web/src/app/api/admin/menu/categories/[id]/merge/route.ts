import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { applyChanges, childrenOf, diffMenus, loadMenu, menuAction } from '@/server/menu-history';
import { planMerge } from '@/server/menu-tools';
import { novaryqCategoryLock } from '@/server/novaryq/menu-master';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../../../_tenant';
import { withBranch } from '../../../import/_helpers';

const Body = z.object({
  branchId: z.string().min(1),
  intoId: z.string().min(1),
  /** A dish whose name is already in the other category: keep both on, or switch the moved one off. */
  sameName: z.enum(['keep', 'off']).default('keep'),
  preview: z.boolean().default(false),
}).strict();

/** POST /api/admin/menu/categories/[id]/merge : move every dish to another category and delete this one. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const menu = await loadMenu(branchId);
    const from = menu.category.get(id);
    const into = menu.category.get(body.intoId);
    if (!from || !into || id === body.intoId) return notFound('Category');
    const lock = await novaryqCategoryLock(restaurantId, [id]);
    if (lock) return lock;
    // Deleting the category would silently end these.
    const [offers, hours] = await Promise.all([prisma.offerCategoryScope.count({ where: { categoryId: id } }), prisma.happyHourRule.count({ where: { categoryId: id } })]);
    if (offers + hours > 0) {
      return Response.json({ error: `An offer or happy hour uses ${from.name}. Change that first, then try again.`, reason: 'in_use' }, { status: 409 });
    }
    if (body.preview) {
      const { next, same } = planMerge(menu, id, body.intoId, body.sameName);
      return Response.json({ dishes: childrenOf(menu, 'item', id).length, same: same.map((s) => ({ name: menu.item.get(s)!.name, newName: next.item.get(s)!.name })) });
    }
    const summary = `Moved ${from.name} into ${into.name}`;
    const count = await menuAction({ branchIds: [branchId], action: 'merge', actorId, summary }, async (tx, menus) => {
      const now = menus.get(branchId)!;
      if (!now.category.has(id) || !now.category.has(body.intoId)) throw notFound('Category');
      await applyChanges(tx, diffMenus(now, planMerge(now, id, body.intoId, body.sameName).next));
      return childrenOf(now, 'item', id).length;
    });
    await audit('menu.bulk_change', { actorId, restaurantId, entityType: 'Branch', entityId: branchId, after: { summary, count } });
    return Response.json({ count });
  });
}
