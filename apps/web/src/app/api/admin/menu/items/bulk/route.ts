import { NextRequest } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/server/db';
import { requireRestaurantAdminApi } from '@/server/api-auth';
import { requireRestaurant } from '@/server/tenancy';
import { audit } from '@/server/audit';
import { sendMenuToggleAlert } from '@/server/alerts';
import { log } from '@/server/log';
import { menuAction } from '@/server/menu-history';
import { MAX_PRICE, parseOrJsonError } from '@/server/zod-helpers';
import { novaryqItemLock } from '@/server/novaryq/menu-master';
import { changedPrice } from '@/lib/bulk-price';
import { notFound } from '../../_tenant';

const roundTo = z.literal([1, 5, 10]).optional();
const Price = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('set'), value: z.number().min(0).max(MAX_PRICE), roundTo }).strict(),
  z.object({ mode: z.literal('add'), value: z.number().min(-MAX_PRICE).max(MAX_PRICE), roundTo }).strict(),
  z.object({ mode: z.literal('percent'), value: z.number().min(-100).max(1000), roundTo }).strict()
]);

const Body = z.object({
  ids: z.array(z.string().min(1)).min(1).max(2000).transform((ids) => [...new Set(ids)]),
  patch: z.object({
    isAvailable: z.boolean().optional(),
    isPopular: z.boolean().optional(),
    isRecommended: z.boolean().optional(),
    categoryId: z.string().min(1).optional(),
    isVeg: z.boolean().optional(),
    spicyLevel: z.number().int().min(0).max(3).optional(),
    prepTimeMin: z.number().int().min(1).max(180).optional(),
    price: Price.optional()
  }).strict().refine((p) => Object.keys(p).length > 0, { message: 'patch must have at least one field' }),
  reason: z.string().optional().nullable()
});

type PriceRow = { id: string; item: { id: string; name: string }; before: number; after: number };

/** Writes the new prices in one statement. The rows are already locked and belong to the caller. */
function writePrices(tx: Prisma.TransactionClient, table: 'MenuItem' | 'MenuItemVariant', rows: PriceRow[]) {
  return tx.$executeRaw`
    UPDATE ${Prisma.raw(`"${table}"`)} t
    SET "price" = v.price, "updatedAt" = now() AT TIME ZONE 'UTC'
    FROM unnest(${rows.map((r) => r.id)}::text[], ${rows.map((r) => r.after.toFixed(2))}::text[]::numeric[]) AS v(id, price)
    WHERE t."id" = v.id`;
}

const priceById = (rows: PriceRow[], key: 'before' | 'after') => Object.fromEntries(rows.map((r) => [r.id, r[key]]));

export async function POST(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const session = gate;
  const restaurant = await requireRestaurant();
  const parsed = parseOrJsonError(Body, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const { ids, patch, reason } = parsed;

  // Tenancy: every item must belong to a branch of the requesting admin's restaurant.
  const owned = await prisma.menuItem.findMany({
    where: { id: { in: ids }, branch: { restaurantId: restaurant.id } },
    select: { branchId: true }
  });
  if (owned.length !== ids.length) {
    return Response.json(
      { error: 'Some items do not belong to this restaurant.', code: 'auth/forbidden', reason: 'cross_tenant' },
      { status: 403 }
    );
  }

  const { price, ...fields } = patch;

  // "POS: Novaryq": price and availability of linked items are owned by Novaryq.
  if (patch.isAvailable !== undefined || price) {
    const lock = await novaryqItemLock(restaurant.id, ids, {
      isAvailable: patch.isAvailable,
      price: price && ((current) => changedPrice(current, price))
    });
    if (lock) return lock;
  }

  const result = await menuAction({
    branchIds: owned.map((i) => i.branchId), action: 'edit', actorId: session.user.id,
    summary: `Edited ${ids.length} ${ids.length === 1 ? 'dish' : 'dishes'}`
  }, async (tx) => {
    // Lock first, read after: a second change waits here and then starts from the first one's prices.
    await tx.$queryRaw`SELECT "id" FROM "MenuItem" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR NO KEY UPDATE`;
    if (price) await tx.$queryRaw`SELECT "id" FROM "MenuItemVariant" WHERE "menuItemId" = ANY(${ids}) ORDER BY "id" FOR NO KEY UPDATE`;
    const items = await tx.menuItem.findMany({
      where: { id: { in: ids }, branch: { restaurantId: restaurant.id } },
      select: {
        id: true, name: true, price: true, isAvailable: true, branchId: true,
        branch: { select: { id: true, name: true } },
        variants: { select: { id: true, price: true } }
      }
    });

    if (patch.categoryId !== undefined) {
      const category = await tx.category.findFirst({
        where: { id: patch.categoryId, branch: { restaurantId: restaurant.id } },
        select: { branchId: true }
      });
      if (!category || items.some((i) => i.branchId !== category.branchId)) return notFound('Category');
    }

    let itemPrices: PriceRow[] = [];
    let sizePrices: PriceRow[] = [];
    if (price) {
      const row = (r: { id: string; price: Prisma.Decimal }, item: PriceRow['item']): PriceRow =>
        ({ id: r.id, item, before: Number(r.price), after: changedPrice(Number(r.price), price) });
      itemPrices = items.map((i) => row(i, i));
      // A size replaces the base price, so relative changes must reach it; 'set' is for the base price only.
      if (price.mode !== 'set') sizePrices = items.flatMap((i) => i.variants.map((v) => row(v, i)));
      const all = [...itemPrices, ...sizePrices];
      const below = all.filter((r) => r.after < 0);
      const bad = below.length > 0 ? below : all.filter((r) => r.after > MAX_PRICE);
      if (bad.length > 0) {
        const names = [...new Set(bad.map((r) => r.item))].map((i) => i.name);
        const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
        return Response.json(
          { error: `The new price would be ${below.length > 0 ? 'below ₹0' : 'too high'} for ${names.slice(0, 3).join(', ')}${more}. Nothing was changed.`, reason: 'bad_price' },
          { status: 400 }
        );
      }
      itemPrices = itemPrices.filter((r) => r.after !== r.before);
      sizePrices = sizePrices.filter((r) => r.after !== r.before);
      if (itemPrices.length > 0) await writePrices(tx, 'MenuItem', itemPrices);
      if (sizePrices.length > 0) await writePrices(tx, 'MenuItemVariant', sizePrices);
    }

    if (Object.keys(fields).length > 0) {
      await tx.menuItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: fields });
    }
    return { items, itemPrices, sizePrices };
  });
  if (result instanceof Response) return result;
  const { items, itemPrices, sizePrices } = result;

  await audit('menu.bulk_toggle', {
    actorId: session.user.id,
    restaurantId: restaurant.id,
    ...(price ? { before: { prices: priceById(itemPrices, 'before'), sizePrices: priceById(sizePrices, 'before') } } : {}),
    after: {
      count: items.length,
      patch,
      ...(price ? { prices: priceById(itemPrices, 'after'), sizePrices: priceById(sizePrices, 'after') } : {})
    }
  });

  // How many rows actually flipped, from the state read before the write.
  const flipCount = patch.isAvailable === undefined ? 0 : items.filter((i) => i.isAvailable !== patch.isAvailable).length;
  const firstBranch = items[0]?.branch;

  // Alert hook — only when isAvailable was part of the patch AND at least one
  // row actually flipped. Synthetic entityId keeps each bulk op debounce-distinct.
  if (patch.isAvailable !== undefined && flipCount > 0) {
    const entityId = `bulk:${firstBranch?.id ?? restaurant.id}:${Date.now()}`;
    sendMenuToggleAlert({
      restaurantId: restaurant.id,
      kind: 'bulk',
      entityType: 'Bulk',
      entityId,
      entityName: 'Bulk update',
      restaurantName: restaurant.name,
      branchName: firstBranch?.name ?? null,
      actorName: session.user.name ?? session.user.email ?? null,
      actorEmail: session.user.email ?? null,
      actorRole: session.user.role,
      oldStatus: `${flipCount} item${flipCount === 1 ? '' : 's'} ${patch.isAvailable ? 'disabled' : 'enabled'}`,
      newStatus: `${flipCount} item${flipCount === 1 ? '' : 's'} ${patch.isAvailable ? 'enabled' : 'disabled'}`,
      reason: reason ?? null,
      timestamp: new Date(),
      detailUrl: `${process.env.NEXTAUTH_URL ?? ''}/admin/menu`
    }).catch((e) => log.error({ err: (e as Error).message }, 'sendMenuToggleAlert(bulk) failed'));
  }

  return Response.json({ count: items.length, sizes: sizePrices.length });
}

/**
 * DELETE /api/admin/menu/items/bulk
 *
 * Bulk-delete menu items. Body: `{ ids: string[], reason?: string }`.
 *
 * Why a custom handler rather than reusing the single-item DELETE in a loop:
 *
 *   1. ONE tenancy check up front (a loop would hit the DB N+1 times).
 *   2. ATOMIC delete inside `prisma.menuItem.deleteMany` — either every
 *      deletable item drops or none do, so a partial failure doesn't leave
 *      the UI desynced.
 *   3. CLEAR ERROR when foreign keys block the delete. Menu items are
 *      referenced by FreebieRule (`onDelete: Restrict`) and historical
 *      OrderItem rows. We CHECK for those first and tell the admin which
 *      items can't be hard-deleted, with a one-button fallback to hide
 *      them instead — the bulk-toggle codepath already supports that.
 *
 * Reasons the client knows how to render:
 *   - `cross_tenant`     — at least one id isn't theirs
 *   - `fk_in_use`        — some items are referenced (orders/freebies)
 *                          and should be hidden rather than deleted
 *   - `not_found`        — every id was already gone
 */
const DeleteBody = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  reason: z.string().max(500).optional().nullable(),
});

export async function DELETE(req: NextRequest) {
  const gate = await requireRestaurantAdminApi();
  if (gate instanceof Response) return gate;
  const session = gate;
  const restaurant = await requireRestaurant();

  const parsed = parseOrJsonError(DeleteBody, await req.json().catch(() => null));
  if (parsed instanceof Response) return parsed;
  const { ids, reason } = parsed;

  // Tenancy: every id must belong to a branch of the caller's restaurant.
  // We fetch the actual rows so we can also tell the audit log what NAMES
  // were deleted (much friendlier than just IDs in the activity feed).
  const ownedRows = await prisma.menuItem.findMany({
    where: { id: { in: ids }, branch: { restaurantId: restaurant.id } },
    select: { id: true, name: true, branchId: true },
  });
  const ownedIds = new Set(ownedRows.map((r) => r.id));
  const missingIds = ids.filter((id) => !ownedIds.has(id));
  if (missingIds.length > 0) {
    return Response.json(
      {
        error: missingIds.length === ids.length
          ? 'None of those items exist anymore.'
          : `${missingIds.length} of ${ids.length} items don't belong to this restaurant or were already deleted.`,
        code: 'auth/forbidden',
        reason: missingIds.length === ids.length ? 'not_found' : 'cross_tenant',
        missingIds,
      },
      { status: missingIds.length === ids.length ? 404 : 403 },
    );
  }

  // Count cascade-side-effects BEFORE the transaction so the audit log +
  // the success toast can name what got swept up. See the single-item
  // handler for the full rationale on why we sever OrderItem (snapshotted
  // fields preserve invoice integrity) but switch off the
  // combos and delete ComboItem + FreebieRule.
  const [orderRefCount, comboRefCount, freebieRefCount] = await Promise.all([
    prisma.orderItem.count({ where: { menuItemId: { in: ids } } }),
    prisma.combo.count({ where: { items: { some: { menuItemId: { in: ids } } } } }),
    prisma.freebieRule.count({ where: { menuItemId: { in: ids } } }),
  ]);

  // Cascade-clean bulk delete inside a single transaction. Atomic: a
  // failure anywhere in the chain rolls back the OrderItem severance, so
  // past invoices either ALL stay intact or NONE do — never a half-state.
  let deletedCount = 0;
  try {
    const result = await menuAction({
      branchIds: ownedRows.map((r) => r.branchId), action: 'delete', actorId: session.user.id,
      summary: `Deleted ${ids.length} ${ids.length === 1 ? 'dish' : 'dishes'}`,
    }, async (tx) => {
      // 1. Sever OrderItem references (preserve snapshotted invoice data).
      if (orderRefCount > 0) {
        await tx.orderItem.updateMany({
          where: { menuItemId: { in: ids } },
          data: { menuItemId: null },
        });
      }
      // 2. Switch off the combos that lose a dish, then drop the memberships.
      if (comboRefCount > 0) {
        await tx.combo.updateMany({ where: { items: { some: { menuItemId: { in: ids } } } }, data: { isAvailable: false } });
        await tx.comboItem.deleteMany({ where: { menuItemId: { in: ids } } });
      }
      // 3. Drop freebie rules that gift any of these items.
      if (freebieRefCount > 0) {
        await tx.freebieRule.deleteMany({ where: { menuItemId: { in: ids } } });
      }
      // 4. Finally, the menu items themselves (scoped to tenancy).
      return tx.menuItem.deleteMany({
        where: { id: { in: ids }, branch: { restaurantId: restaurant.id } },
      });
    });
    deletedCount = result.count;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    // Safety net: if a FUTURE migration adds another restrict-FK we
    // didn't enumerate, the cascade chain is incomplete and Prisma
    // raises P2003. Surface a structured 409 so the client can fall
    // back to "Hide instead" rather than seeing a generic 500.
    if (e.code === 'P2003' || /Foreign key constraint/i.test(e.message ?? '')) {
      log.warn({ ids, msg: e.message }, 'bulk delete blocked by an unenumerated FK');
      return Response.json(
        {
          error: `Selected items are still referenced by something we couldn't safely cascade. Mark them Unavailable instead.`,
          reason: 'fk_in_use',
          blockedIds: ids,
          deletableIds: [],
        },
        { status: 409 },
      );
    }
    log.error({ err: e.message, restaurantId: restaurant.id, count: ids.length }, 'bulk delete failed');
    return Response.json(
      {
        error: 'Could not delete the selected items. Try again, or hide them instead.',
        reason: 'delete_failed',
      },
      { status: 500 },
    );
  }

  await audit('menu.bulk_delete', {
    actorId: session.user.id,
    restaurantId: restaurant.id,
    entityType: 'MenuItem',
    after: {
      count: deletedCount,
      names: ownedRows.filter((r) => ids.includes(r.id)).map((r) => r.name),
      cascaded: { orderItems: orderRefCount, combos: comboRefCount, freebieRules: freebieRefCount },
      reason: reason ?? null,
    },
  });

  // Cascade-clean bulk delete always deletes EVERY listed id (no partial
  // FK-block path anymore), so the response shape is simple: deleted
  // count + side-effect summary the UI can surface in its toast.
  return Response.json(
    {
      deleted: deletedCount,
      blocked: 0,
      cascaded: {
        orderItems: orderRefCount,
        combos: comboRefCount,
        freebieRules: freebieRefCount,
      },
    },
    { status: 200 },
  );
}
