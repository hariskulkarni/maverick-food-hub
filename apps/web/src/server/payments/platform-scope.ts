/**
 * The platform gateway keys in the environment belong to one restaurant group. In production only that group
 * (PLATFORM_GATEWAY_GROUP_ID, the id of its top restaurant) may take new payments with them.
 */
import { prisma } from '../db';

export async function mayUsePlatformGateway(restaurantId: string): Promise<boolean> {
  if (process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true') return true;
  const group = process.env.PLATFORM_GATEWAY_GROUP_ID;
  if (!group) return false;
  let id: string | null = restaurantId;
  for (let depth = 0; id && depth < 5; depth++) {
    if (id === group) return true;
    const r: { parentId: string | null } | null = await prisma.restaurant.findUnique({ where: { id }, select: { parentId: true } });
    id = r?.parentId ?? null;
  }
  return false;
}
