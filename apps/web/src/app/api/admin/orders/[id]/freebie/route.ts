/**
 *   DELETE /api/admin/orders/[id]/freebie — remove the freebie from an order:
 *           delete the isFreebie OrderItem line, clear order.freebieRuleId, and
 *           restore one unit of the rule's stock.
 *   POST   /api/admin/orders/[id]/freebie — swap the freebie to a different gift
 *           item belonging to the same freebie rule's branch. Body: { menuItemId }.
 *
 * Only allowed while the order is RECEIVED or ACCEPTED (before prep starts).
 * The caller must be an ADMIN of the order's restaurant.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/server/db';
import { audit } from '@/server/audit';
import { restoreFreebieStock } from '@/server/freebies';
import { menuItemInBranch } from '../../../freebies/_helpers';
import { requireOwnedOrderForAdmin } from '../../_helpers';

export const dynamic = 'force-dynamic';

const EDITABLE_STATUSES = ['RECEIVED', 'ACCEPTED'] as const;

const SwapBody = z.object({
  menuItemId: z.string().min(1)
});

function loadEditableOrder(id: string) {
  return prisma.order.findUnique({ where: { id }, include: { items: true } });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const owned = await requireOwnedOrderForAdmin(id);
  if ('error' in owned) return owned.error;

  const order = await loadEditableOrder(id);
  if (!order) return Response.json({ error: 'Order not found', reason: 'not_found' }, { status: 404 });
  if (!EDITABLE_STATUSES.includes(order.status as any)) {
    return Response.json({ error: 'Freebie can only be changed before prep (RECEIVED/ACCEPTED)', reason: 'status_locked' }, { status: 409 });
  }

  const freebieLine = order.items.find((i) => i.isFreebie);
  const ruleId = order.freebieRuleId;
  if (!freebieLine && !ruleId) {
    return Response.json({ error: 'This order has no freebie', reason: 'no_freebie' }, { status: 404 });
  }

  if (freebieLine) await prisma.orderItem.delete({ where: { id: freebieLine.id } });

  // H9: restoreFreebieStock now clears order.freebieRuleId atomically as its
  // idempotency guard and restores stock, so we no longer null the link here.
  if (ruleId) await restoreFreebieStock(order.id, ruleId);
  // Also how the kitchen app hears of it (server/kitchen-app.ts).
  await audit('order.freebie', { actorId: owned.session.user.id, actorRole: owned.session.user.role, restaurantId: owned.restaurantId, entityType: 'Order', entityId: id, before: { name: freebieLine?.name }, after: { name: null, code: order.code } });

  return Response.json({ ok: true, removed: true });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const owned = await requireOwnedOrderForAdmin(id);
  if ('error' in owned) return owned.error;

  const input = await parseJsonBody(req, SwapBody);
  if (!input.ok) return input.response;
  const data = input.data;

  const order = await loadEditableOrder(id);
  if (!order) return Response.json({ error: 'Order not found', reason: 'not_found' }, { status: 404 });
  if (!EDITABLE_STATUSES.includes(order.status as any)) {
    return Response.json({ error: 'Freebie can only be changed before prep (RECEIVED/ACCEPTED)', reason: 'status_locked' }, { status: 409 });
  }

  const freebieLine = order.items.find((i) => i.isFreebie);
  if (!freebieLine) return Response.json({ error: 'This order has no freebie to swap', reason: 'no_freebie' }, { status: 404 });

  if (!(await menuItemInBranch(data.menuItemId, order.branchId))) {
    return Response.json({ error: 'Gift item does not belong to this branch', reason: 'item_not_in_branch' }, { status: 400 });
  }

  const newItem = await prisma.menuItem.findUnique({
    where: { id: data.menuItemId },
    select: { name: true }
  });

  const updated = await prisma.orderItem.update({
    where: { id: freebieLine.id },
    data: {
      menuItemId: data.menuItemId,
      name: newItem?.name ?? freebieLine.name,
      unitPrice: new Prisma.Decimal(0),
      isFreebie: true
    }
  });

  await audit('order.freebie', { actorId: owned.session.user.id, actorRole: owned.session.user.role, restaurantId: owned.restaurantId, entityType: 'Order', entityId: id, before: { name: freebieLine.name }, after: { name: updated.name, code: order.code } });
  return Response.json({ ok: true, swapped: true, itemName: updated.name });
}
