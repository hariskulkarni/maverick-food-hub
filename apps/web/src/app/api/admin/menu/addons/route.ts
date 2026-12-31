import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { applyChanges, describeChanges, diffMenus, loadMenu, menuAction, type Menu } from '@/server/menu-history';
import { listAddons, planAddonRemoval, planAddons } from '@/server/menu-tools';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../_tenant';
import { withBranch } from '../import/_helpers';

/** GET /api/admin/menu/addons?branchId=… : the add-on groups this menu already uses. */
export async function GET(req: NextRequest) {
  return withBranch(req.nextUrl.searchParams.get('branchId'), async ({ branchId }) => Response.json({ groups: listAddons(await loadMenu(branchId)) }));
}

const id = z.string().min(1).max(100);
const name = z.string().trim().min(1).max(120);
const Group = z.object({
  name,
  required: z.boolean(),
  minSelect: z.number().int().min(0).max(50),
  maxSelect: z.number().int().min(1).max(50),
  options: z.array(z.object({ name, priceDelta: z.number().min(0).max(100_000).multipleOf(0.01), isDefault: z.boolean() }).strict()).min(1).max(50),
}).strict().superRefine((g, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
  const least = g.required ? Math.max(1, g.minSelect) : g.minSelect;
  if (new Set(g.options.map((o) => o.name.toLowerCase())).size < g.options.length) fail('Two add-ons have the same name.');
  if (least > g.maxSelect) fail('"Choose at least" is more than "Choose at most".');
  if (least > g.options.length) fail('There are fewer add-ons than a customer must choose.');
  if (g.options.filter((o) => o.isDefault).length > g.maxSelect) fail('More add-ons are ticked at first than a customer may choose.');
});
const target = { branchId: id, itemIds: z.array(id).min(1).max(5000).transform((ids) => [...new Set(ids)]), preview: z.boolean().default(false) };
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), group: Group, same: z.enum(['update', 'replace', 'skip']), ...target }).strict(),
  z.object({ action: z.literal('remove'), name, ...target }).strict(),
]);

/** POST /api/admin/menu/addons : give many dishes one add-on group, or take it off them; all of them or none. */
export async function POST(req: NextRequest) {
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const plan = (menu: Menu) => (body.action === 'save' ? planAddons(menu, body.itemIds, body.group, body.same) : planAddonRemoval(menu, body.itemIds, body.name));
    // The menu holds only this branch, so a dish of anyone else is "not found".
    const strange = (menu: Menu) => body.itemIds.some((i) => !menu.item.has(i));

    if (body.preview) {
      const menu = await loadMenu(branchId);
      return strange(menu) ? notFound('Dish') : Response.json({ entries: describeChanges(menu, plan(menu)) });
    }
    const dishes = (n: number) => `${n} ${n === 1 ? 'dish' : 'dishes'}`;
    const summary = (n: number) => (body.action === 'save' ? `Put add-ons "${body.group.name}" on ${dishes(n)}` : `Removed add-ons "${body.name}" from ${dishes(n)}`);
    const count = await menuAction({ branchIds: [branchId], action: 'addons', actorId, summary }, async (tx, menus) => {
      const menu = menus.get(branchId)!;
      if (strange(menu)) throw notFound('Dish');
      const next = plan(menu);
      const changes = diffMenus(menu, next);
      await applyChanges(tx, changes);
      return describeChanges(menu, next, changes).length;
    });
    if (count > 0) await audit('menu.bulk_change', { actorId, restaurantId, entityType: 'Branch', entityId: branchId, after: { summary: summary(count) } });
    return Response.json({ count });
  });
}
