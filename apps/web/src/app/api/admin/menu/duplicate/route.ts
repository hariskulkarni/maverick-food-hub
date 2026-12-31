import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { applyChanges, diffMenus, menuAction } from '@/server/menu-history';
import { planDuplicate } from '@/server/menu-tools';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../_tenant';
import { withBranch } from '../import/_helpers';

const id = z.string().min(1);
const Body = z.union([z.object({ branchId: id, itemId: id }).strict(), z.object({ branchId: id, categoryId: id }).strict()]);

/** POST /api/admin/menu/duplicate : a second copy of a dish or a category, with its sizes and add-ons, hidden from customers. */
export async function POST(req: NextRequest) {
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const summary = (name: string | null) => `Duplicated as ${name}`;
    const name = await menuAction({ branchIds: [branchId], action: 'duplicate', actorId, summary }, async (tx, menus) => {
      const menu = menus.get(branchId)!;
      const copy = planDuplicate(menu, body);
      if (copy) await applyChanges(tx, diffMenus(menu, copy.next));
      return copy?.name ?? null;
    });
    if (!name) return notFound('itemId' in body ? 'Dish' : 'Category');
    await audit('menu.bulk_change', { actorId, restaurantId, entityType: 'Branch', entityId: branchId, after: { summary: summary(name) } });
    return Response.json({ name });
  });
}
