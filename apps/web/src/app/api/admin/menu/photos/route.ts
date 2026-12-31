import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { menuAction } from '@/server/menu-history';
import { imageRef, parseOrJsonError } from '@/server/zod-helpers';
import { notFound } from '../_tenant';
import { withBranch } from '../import/_helpers';

const Body = z.object({
  branchId: z.string().min(1),
  photos: z.array(z.object({ itemId: z.string().min(1), url: imageRef.pipe(z.string()) }).strict()).min(1).max(500),
}).strict();

/** POST /api/admin/menu/photos : set the photos of several dishes, after they were uploaded. */
export async function POST(req: NextRequest) {
  const body = parseOrJsonError(Body, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  return withBranch(body.branchId, async ({ branchId, restaurantId, actorId }) => {
    const summary = `Added ${body.photos.length} ${body.photos.length === 1 ? 'photo' : 'photos'}`;
    await menuAction({ branchIds: [branchId], action: 'photos', actorId, summary }, async (tx, menus) => {
      if (body.photos.some((p) => !menus.get(branchId)!.item.has(p.itemId))) throw notFound('One of the dishes');
      for (const p of body.photos) await tx.menuItem.update({ where: { id: p.itemId }, data: { imageUrl: p.url } });
    });
    await audit('menu.bulk_change', { actorId, restaurantId, entityType: 'Branch', entityId: branchId, after: { summary } });
    return Response.json({ count: body.photos.length });
  });
}
