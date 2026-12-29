import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ job: null as any, isActive: false }));
const matches = (where: any) =>
  h.job && h.job.status === where.status && (!where.id || where.id === h.job.id) && (!where.runAt || h.job.runAt <= where.runAt.lte);

vi.mock('@/server/db', () => {
  const prisma: any = {
    job: {
      findFirst: vi.fn(async ({ where }: any) => (matches(where) ? { ...h.job } : null)),
      findMany: vi.fn(async ({ where }: any) => (matches(where) ? [{ ...h.job }] : [])),
      updateMany: vi.fn(async ({ where, data }: any) => { if (!matches(where)) return { count: 0 }; Object.assign(h.job, data); return { count: 1 }; }),
    },
    branch: {
      findUnique: async () => ({ isActive: h.isActive }),
      updateMany: vi.fn(async ({ data }: any) => { h.isActive = data.isActive; return { count: 1 }; }),
    },
  };
  prisma.$transaction = (fn: any) => fn(prisma);
  return { prisma };
});
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { prisma } from '@/server/db';
import { log } from '@/server/log';
import { branchOrdering, isPaused, pausedMessage, sweepExpiredPauses } from '@/server/branch-pause';

const pause = (inMs: number) => { h.job = { id: 'j1', status: 'PENDING', runAt: new Date(Date.now() + inMs), payload: { branchId: 'b1' } }; };

beforeEach(() => { vi.clearAllMocks(); h.isActive = false; h.job = null; });

describe('a timed pause ends by itself', () => {
  it('a read after the end time reopens the branch, without waiting for the cron', async () => {
    pause(-1000);
    expect(await branchOrdering({ id: 'b1', isActive: false })).toEqual({ open: true });
    expect(h.isActive).toBe(true);
    expect(h.job.status).toBe('COMPLETED');
  });

  it('a running pause stays closed and says when orders resume', async () => {
    pause(20 * 60_000);
    const s = await branchOrdering({ id: 'b1', isActive: false });
    expect(s).toMatchObject({ open: false, paused: true });
    expect((s as any).message).toMatch(/paused orders\. Back at/);
    expect(h.isActive).toBe(false);
    expect(await sweepExpiredPauses()).toEqual({ processed: 0, failed: 0 });
  });

  it('a branch switched off without a pause is not reopened', async () => {
    expect(await branchOrdering({ id: 'b1', isActive: false })).toMatchObject({ open: false, paused: false });
    expect(h.isActive).toBe(false);
  });

  it('the sweep reopens once; a second run does nothing', async () => {
    pause(-1000);
    expect(await sweepExpiredPauses()).toEqual({ processed: 1, failed: 0 });
    expect(await sweepExpiredPauses()).toEqual({ processed: 0, failed: 0 });
    expect(h.isActive).toBe(true);
  });

  it('an old pause cannot reopen a branch that was paused again meanwhile', async () => {
    pause(-1000);
    vi.mocked((prisma as any).job.findFirst).mockImplementationOnce(async () => {
      const old = { ...h.job };
      h.job.status = 'CANCELLED'; // the new pause cancels the old row first
      return old;
    });
    await isPaused('b1');
    expect(h.isActive).toBe(false);
  });

  it.each([['the sweep', () => sweepExpiredPauses()], ['a read', () => isPaused('b1')]])('%s does not reopen a branch for a pause that ended over a day ago', async (_n, run) => {
    pause(-25 * 3_600_000);
    await run();
    expect(h.isActive).toBe(false);
    expect(h.job.status).toBe('COMPLETED');
    expect(log.warn).toHaveBeenCalledWith({ branchId: 'b1' }, expect.any(String));
  });

  it('an open-ended pause promises no time', () => {
    expect(pausedMessage()).not.toMatch(/Back at/);
  });
});
