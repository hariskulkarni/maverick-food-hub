/** Switching a branch on or off in Settings ends any earlier pause; saving other fields leaves the pause alone. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ isActive: false, calls: [] as string[] }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => ({ id: 'r1' }) }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/db', () => {
  const tx = {
    job: { updateMany: vi.fn(async ({ data }: any) => { h.calls.push(`pause ${data.status}`); return { count: 1 }; }) },
    branch: { update: vi.fn(async () => { h.calls.push('branch'); }) },
  };
  return { prisma: { job: {}, branch: { findFirst: async () => ({ id: 'b1', isActive: h.isActive }), findUnique: async () => ({}) }, $transaction: (fn: any) => fn(tx) } };
});

import { PATCH } from '@/app/api/admin/settings/branch/[id]/route';

const save = (body: object) => PATCH(new Request('http://x/', { method: 'PATCH', body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: 'b1' }) });
beforeEach(() => { h.calls = []; });

describe('branch settings and pauses', () => {
  it.each([[true, false], [false, true]])('active %s to %s cancels the pending pause first, in the same transaction', async (from, to) => {
    h.isActive = from;
    expect((await save({ isActive: to })).status).toBe(200);
    expect(h.calls).toEqual(['pause CANCELLED', 'branch']);
  });
  it('saving other fields during a pause keeps the pause', async () => {
    h.isActive = false;
    await save({ taxRatePct: 5 });
    await save({ taxRatePct: 5, isActive: false });
    expect(h.calls).toEqual(['branch', 'branch']);
  });
});
