/** Old tips were recorded but never charged: riders must not see them as earnings. */
import { describe, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ report: null as any }));
const row = {
  id: 'a1', deliveredAt: new Date(), baseEarningsAmt: 40, bonusAmt: 10, tipAmt: 25, earningsAmt: 75,
  order: { code: 'T-1', codCollection: null },
};
vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'RIDER' } }) }));
vi.mock('@/server/platform-settings', () => ({ getRiderEarningsGoals: async () => ({ daily: 1, weekly: 1 }) }));
vi.mock('@/server/reports/range', () => ({
  reportRoute: (fn: unknown) => fn,
  parseRange: () => ({ from: new Date(0), to: new Date(), format: 'csv' }),
  deliverReport: (r: any) => { m.report = r; return new Response(''); },
}));
vi.mock('@/server/db', () => ({
  prisma: {
    auditLog: { findMany: async () => [] },
    riderReferral: { findMany: async () => [] },
    riderProfile: { findUnique: async () => ({ id: 'r1', totalEarnings: 50, totalDeliveries: 1, rating: 5 }) },
    riderAssignment: {
      findMany: async ({ where }: any) => (where.cancelPaidAt ? [] : [row]),
      aggregate: async () => ({ _sum: { earningsAmt: 75, tipAmt: 25 }, _count: { _all: 1 } }),
    },
  },
}));

import { GET as earnings } from '@/app/api/rider/earnings/route';
import { GET as statement } from '@/app/api/rider/reports/statement/route';

describe('uncharged tips', () => {
  it('are left out of every earnings figure', async () => {
    const b = await (await earnings()).json();
    expect(b.today.earnings).toBe(50);
    expect(b.week.earnings).toBe(50);
    expect(b.last7Days.at(-1).earnings).toBe(50);
    expect(b.recent[0]).toMatchObject({ earnings: 50, tip: 0 });
    expect(b.lifetime.totalTips).toBe(0);
  });
  it('are left out of the statement', async () => {
    await statement({ url: 'https://x.test/api' } as any);
    expect(m.report.headers).toEqual(['orderCode', 'deliveredAt', 'base', 'bonus', 'total', 'codCollected']);
    expect(m.report.rows[0].slice(2)).toEqual(['40.00', '10.00', '50.00', '0.00']);
  });
});
