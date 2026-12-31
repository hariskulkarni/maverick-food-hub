/**
 * PATCH /api/admin/storefront — save the restaurant's storefront CMS config.
 * The whole config blob is sanitised through parseStorefrontConfig before
 * persisting, so a malformed/oversized payload can never corrupt rendering.
 */
import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { parseStorefrontConfig } from '@/server/storefront-cms';

export const runtime = 'nodejs';

export async function PATCH(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const session = await auth();
  const body = await req.json().catch(() => ({}));
  const config = parseStorefrontConfig(body?.config ?? body);
  // The same column also holds the kitchen settings (storefront/kitchen/route.ts), which this form does not know about: keep them.
  await prisma.$executeRaw`
    UPDATE "Restaurant"
    SET "storefrontConfig" = ${JSON.stringify(config)}::jsonb || jsonb_strip_nulls(jsonb_build_object('kitchen', "storefrontConfig"->'kitchen')),
        "updatedAt" = now() AT TIME ZONE 'UTC'
    WHERE "id" = ${restaurant.id}`;
  // Bust the public storefront's cache so the change shows immediately.
  try { revalidatePath(`/r/${restaurant.slug}`); } catch { /* best-effort */ }
  await audit('restaurant.settings.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: restaurant.id,
    entityType: 'Restaurant',
    entityId: restaurant.id,
    after: {
      storefront: 'updated',
      heroType: config.hero.type,
      slides: config.hero.slides.length,
      blocks: config.blocks.length,
      announcement: config.announcement.enabled,
      about: config.about.enabled,
      fontPair: config.theme.fontPair,
    },
  }).catch(() => {});
  return Response.json({ ok: true, config });
}
