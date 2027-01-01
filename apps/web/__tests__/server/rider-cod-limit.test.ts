/** COD cash limit: cash in hand + cash still to collect decides whether a rider may take more. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ config: {} as any, held: 0, pending: 0 }));
vi.mock('@/server/2fa', () => ({ getPlatformSecurity: async () => m.config, setPlatformSecurity: async () => {} }));

import { codLimitAllows, DEFAULT_RIDER_COD_LIMIT } from '@/server/rider-cod';

const db = {
  codCollection: {
    aggregate: async () => ({ _sum: { amountToCollect: m.pending } }),
    findMany: async () => [{ status: 'COLLECTED', amountToCollect: m.held, amountCollected: m.held }],
  },
} as any;

beforeEach(() => { m.config = {}; m.held = 0; m.pending = 0; });

describe('codLimitAllows', () => {
  it('defaults to ₹3000 and counts held plus pending cash', async () => {
    m.held = 2000; m.pending = 600;
    expect(await codLimitAllows(db, 'r1', 400)).toEqual({ ok: true, outstanding: 2600, limit: DEFAULT_RIDER_COD_LIMIT });
    expect((await codLimitAllows(db, 'r1', 401)).ok).toBe(false);
  });
  it('a rider carrying nothing may take one order above the limit', async () => {
    expect((await codLimitAllows(db, 'r1', 9000)).ok).toBe(true);
  });
  it('uses the configured limit and ignores an invalid one', async () => {
    m.held = 900;
    m.config = { riderCodLimit: 1000 };
    expect((await codLimitAllows(db, 'r1', 200)).ok).toBe(false);
    m.config = { riderCodLimit: 5 };
    expect((await codLimitAllows(db, 'r1', 200)).limit).toBe(3000);
  });
});
