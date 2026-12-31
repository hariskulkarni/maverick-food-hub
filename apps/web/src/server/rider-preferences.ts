import { Prisma } from '@prisma/client';
import { prisma } from './db';

/** On a break now? A break with an end time is over once that time has passed. */
export function onBreak(p: { breakMode: boolean; breakUntil: Date | null } | null | undefined, now = new Date()): boolean {
  return !!p?.breakMode && (!p.breakUntil || p.breakUntil > now);
}

/** The same rule as a RiderProfile filter; riders who never opened their preferences have no row and are not on a break. */
export const notOnBreak = (now = new Date()): Prisma.RiderProfileWhereInput => ({
  NOT: { preferences: { is: { breakMode: true, OR: [{ breakUntil: null }, { breakUntil: { gt: now } }] } } },
});

/** Does any zone the rider typed (an area, city or PIN code) appear in one of these places? */
export function inPreferredZone(zones: string[] | undefined, places: (string | null | undefined)[]): boolean {
  const text = places.filter(Boolean).join(' | ').toLowerCase();
  return !!zones?.some((z) => z.trim() && text.includes(z.trim().toLowerCase()));
}

/**
 * One row per rider, made on first use. The app asks for it several times at once when it opens;
 * upsert() is then a race where the loser fails with P2002, and by that time the row exists.
 */
export async function saveRiderPreferences(riderId: string, data: Omit<Prisma.RiderPreferencesUncheckedUpdateInput, 'riderId'> = {}) {
  const save = () => prisma.riderPreferences.upsert({
    where: { riderId },
    update: data,
    create: { ...(data as Omit<Prisma.RiderPreferencesUncheckedCreateInput, 'riderId'>), riderId },
  });
  return save().catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return save();
    throw e;
  });
}
