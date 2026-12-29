import { Prisma } from '@prisma/client';
import { prisma } from './db';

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
