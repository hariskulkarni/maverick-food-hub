/** Server figures follow the India day and clock on a server set to another zone. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ wheres: [] as any[] }));
vi.mock('@/server/db', () => ({
  prisma: {
    order: { findMany: async ({ where }: any) => { h.wheres.push(where); return [{ placedAt: new Date('2026-12-28T20:00:00Z'), total: 250 }]; } }
  }
}));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({ user: { id: 'u1' } }) }));

import { POST } from '@/app/api/platform/payouts/preview/route';
import { gmvSeries, peakHours } from '@/server/platform-analytics';

const zone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/New_York';
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T20:30:00Z') }); // 02:00 on Tuesday the 29th in India
});
afterAll(() => {
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
});

describe('India day on a server in New York', () => {
  it('daily sales and peak hours', async () => {
    const series = await gmvSeries(3);
    expect(series).toEqual([{ day: '2026-12-27', gmv: 0 }, { day: '2026-12-28', gmv: 0 }, { day: '2026-12-29', gmv: 250 }]);
    expect(h.wheres[0].placedAt.gte.toISOString()).toBe('2026-12-26T18:30:00.000Z');
    expect((await peakHours()).filter((b) => b.count)).toEqual([{ hour: 1, count: 1 }]);
  });

  it('payout preview: 8 pm means 8 pm in India', async () => {
    const pay = async (hour: number) => {
      const r = await POST(new Request('http://x', {
        method: 'POST',
        body: JSON.stringify({
          rule: { baseAmount: 30, dinnerPeakStartMin: 1140, dinnerPeakEndMin: 1380, dinnerPeakBonus: 10 },
          scenarios: [{ label: 'x', distanceKm: 1, hour, minute: 0, dayOfWeek: 3, subtotal: 400, paymentMethod: 'COD' }]
        })
      }) as any);
      expect(r.status).toBe(200);
      return (await r.json()).results[0].breakdown.payout;
    };
    expect(await pay(20) - await pay(16)).toBe(10);
  });
});
