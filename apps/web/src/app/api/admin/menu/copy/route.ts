import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { applyChanges, describeChanges, diffMenus, loadMenus, menuAction } from '@/server/menu-history';
import { planCopy } from '@/server/menu-tools';
import { menuMasterState, novaryqBulkImportLock } from '@/server/novaryq/menu-master';
import { accessibleSet } from '@/server/tenancy';
import { parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../_tenant';
import { withBranch } from '../import/_helpers';
import { notApproved } from '@/lib/onboarding/approval';

/**
 * Branches this person may copy a menu into: of approved restaurants they are an ADMIN of.
 * Not userCanAccessRestaurant, which also lets kitchen accounts in.
 */
async function targetsFor(userId: string, sourceBranchId: string) {
  const mine = [...(await accessibleSet(userId)).values()].filter((e) => e.role === 'ADMIN' && !notApproved(e.restaurant));
  return prisma.branch.findMany({
    where: { restaurantId: { in: mine.map((e) => e.restaurant.id) }, id: { not: sourceBranchId } },
    orderBy: [{ restaurant: { name: 'asc' } }, { name: 'asc' }],
    select: { id: true, name: true, restaurantId: true, restaurant: { select: { name: true } } },
  });
}

/** GET /api/admin/menu/copy?branchId=… : where this menu can be copied to. */
export async function GET(req: NextRequest) {
  return withBranch(req.nextUrl.searchParams.get('branchId'), async ({ branchId, actorId }) => {
    const branches = await targetsFor(actorId, branchId);
    const managed = new Map<string, boolean>();
    for (const id of new Set(branches.map((b) => b.restaurantId))) managed.set(id, (await menuMasterState(id)).on);
    return Response.json({ targets: branches.map((b) => ({ id: b.id, name: b.name, restaurant: b.restaurant.name, managed: managed.get(b.restaurantId) })) });
  });
}

const id = z.string().min(1).max(100);
const Body = z.object({
  branchId: id,
  /** Left out: the whole menu. */
  categoryIds: z.array(id).min(1).max(500).optional(),
  targets: z.array(id).min(1).max(20).transform((t) => [...new Set(t)]),
  prices: z.boolean(),
  availability: z.boolean(),
  preview: z.boolean().default(false),
}).strict();

/** POST /api/admin/menu/copy : copy categories, or the whole menu, into other branches; all of them or none. */
export async function POST(req: NextRequest) {
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const allowed = new Map((await targetsFor(actorId, branchId)).map((b) => [b.id, b]));
    const targets = body.targets.map((t) => allowed.get(t));
    if (targets.some((t) => !t)) return notFound('Outlet');
    for (const target of new Set(targets.map((t) => t!.restaurantId))) {
      const lock = await novaryqBulkImportLock(target);
      if (lock) return lock;
    }

    if (body.preview) {
      const menus = await loadMenus(prisma, [branchId, ...body.targets]);
      return Response.json({
        targets: targets.map((t) => {
          const menu = menus.get(t!.id)!;
          return { id: t!.id, name: `${t!.restaurant.name}, ${t!.name}`, entries: describeChanges(menu, planCopy(menus.get(branchId)!, menu, t!.id, body)) };
        }),
      });
    }

    const source = await prisma.branch.findUniqueOrThrow({ where: { id: branchId }, select: { name: true, restaurant: { select: { name: true } } } });
    const summary = `Copied ${body.categoryIds ? `${body.categoryIds.length} ${body.categoryIds.length === 1 ? 'category' : 'categories'}` : 'the menu'} from ${source.restaurant.name}, ${source.name}`;
    const count = await menuAction({ branchIds: body.targets, action: 'copy', actorId, summary }, async (tx, menus) => {
      const from = (await loadMenus(tx, [branchId])).get(branchId)!;
      let changed = 0;
      for (const [target, menu] of menus) {
        const changes = diffMenus(menu, planCopy(from, menu, target, body));
        changed += changes.length > 0 ? 1 : 0;
        await applyChanges(tx, changes);
      }
      return changed;
    });
    for (const t of targets) await audit('menu.bulk_change', { actorId, restaurantId: t!.restaurantId, entityType: 'Branch', entityId: t!.id, after: { summary, fromRestaurantId: restaurantId } });
    return Response.json({ targets: targets.length, changed: count });
  });
}
