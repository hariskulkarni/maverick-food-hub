/**
 * PATCH /api/admin/storefront/kitchen: save the restaurant's "Kitchen & KOT" settings.
 * Same people as the storefront design. Only the `kitchen` key is written, in one
 * statement, so a design save at the same moment cannot lose either change.
 */
import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { audit } from '@/server/audit';
import { auth } from '@/server/auth';
import { kitchenSettingsOf, kitchenSettingsProblem, parseKitchenSettings } from '@/lib/kitchen-settings';

export const runtime = 'nodejs';

export async function PATCH(req: NextRequest) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const body = await req.json().catch(() => null) as { restaurantId?: unknown; settings?: unknown } | null;
  // The page was opened for one restaurant and another was picked since, in a second tab.
  if (body?.restaurantId !== restaurant.id) {
    return Response.json({ error: 'You switched to another restaurant. Reload the page, then save again.', reason: 'restaurant_changed' }, { status: 409 });
  }
  const problem = kitchenSettingsProblem(body.settings);
  if (problem) return Response.json({ error: problem, reason: 'invalid' }, { status: 400 });

  const settings = parseKitchenSettings(body.settings);
  await prisma.$executeRaw`
    UPDATE "Restaurant"
    SET "storefrontConfig" = CASE WHEN jsonb_typeof("storefrontConfig") = 'object' THEN "storefrontConfig" ELSE '{}'::jsonb END
          || jsonb_build_object('kitchen', ${JSON.stringify(settings)}::jsonb),
        "updatedAt" = now() AT TIME ZONE 'UTC'
    WHERE "id" = ${restaurant.id}`;
  const session = await auth();
  await audit('restaurant.settings.update', {
    actorId: session?.user?.id,
    actorRole: session?.user?.role,
    restaurantId: restaurant.id,
    entityType: 'Restaurant',
    entityId: restaurant.id,
    before: { kitchen: kitchenSettingsOf(restaurant.storefrontConfig) },
    after: { kitchen: settings },
  }).catch(() => {});
  return Response.json({ ok: true, settings });
}
