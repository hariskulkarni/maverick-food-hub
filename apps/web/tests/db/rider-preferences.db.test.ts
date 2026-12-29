import { afterAll, expect, it } from 'vitest';
import { prisma } from '@/server/db';
import { saveRiderPreferences } from '@/server/rider-preferences';

afterAll(() => prisma.$disconnect());

it('several first requests at once all get the one row', async () => {
  for (let round = 0; round < 10; round++) {
    const user = await prisma.user.create({ data: { role: 'RIDER', name: 'prefs', riderProfile: { create: { vehicleType: 'BIKE' } } }, include: { riderProfile: true } });
    const riderId = user.riderProfile!.id;
    const rows = await Promise.all(Array.from({ length: 8 }, (_, i) => saveRiderPreferences(riderId, i === 0 ? { maxBatchSize: 2 } : {})));
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
    expect((await prisma.riderPreferences.findUniqueOrThrow({ where: { riderId } })).maxBatchSize).toBe(2);
    await prisma.user.delete({ where: { id: user.id } });
  }
});
