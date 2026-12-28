import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ordering: { open: true } as any }));
vi.mock('@/server/branch-pause', () => ({ branchOrdering: async () => h.ordering }));

import { branchState } from '@/server/branch-status';

const now = new Date('2026-12-28T06:30:00Z'); // Monday 12:00 IST
const hours = (openMin: number, closeMin: number) => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openMin, closeMin }));
const state = async (ordering: any, rows = hours(660, 1380)) => { h.ordering = ordering; return branchState({ id: 'b', isActive: true, hours: rows }, now); };

describe('branchState', () => {
  it('says open only when orders are accepted inside opening hours', async () => {
    expect((await state({ open: true })).state).toBe('open');
    expect((await state({ open: true }, hours(1080, 1380))).state).toBe('closed');
  });
  it('tells a pause from a branch that is switched off', async () => {
    const paused = await state({ open: false, paused: true, until: new Date('2026-12-28T07:30:00Z') });
    expect(paused).toMatchObject({ state: 'paused', label: expect.stringMatching(/1:00/) });
    expect((await state({ open: false, paused: true })).label).toBe('Paused until you resume');
    expect((await state({ open: false, paused: false })).state).toBe('off');
  });
});
