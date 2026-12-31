/** Texts that showed a missing number, an internal name or a code field to people. */
import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'RIDER' } }) }));
vi.mock('@/server/rider-preferences', () => ({ onBreak: () => false, saveRiderPreferences: vi.fn() }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({}) }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/audit', () => ({ audit: vi.fn() }));
vi.mock('@/server/db', () => ({
  prisma: {
    riderProfile: { findUnique: async () => ({ id: 'p1' }) },
    brand: { findUnique: async () => ({ id: 'b1' }) },
    restaurant: { findMany: async () => [{ id: 'r1', name: 'Test Kitchen', brandId: 'b2' }] },
  },
}));

import { deleteWithOrdersWarning } from '@/app/platform/restaurants/explorer';
import { friendlyProgress } from '@/app/(customer)/profile/rewards/rewards-client';
import { CheckList } from '@/app/admin/onboarding/steps/golive-step';
import { CategorySchedulePanel } from '@/app/admin/menu/category-schedule-panel';
import { PATCH } from '@/app/api/rider/preferences/route';
import { POST } from '@/app/api/platform/brands/[id]/restaurants/route';

const json = (method: string, body: unknown) =>
  new Request('http://t/x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('clear texts', () => {
  it('delete warning reads well with one, many or an unknown number of orders', () => {
    expect(deleteWithOrdersWarning(1)).toMatch(/^This restaurant has 1 order\./);
    expect(deleteWithOrdersWarning(12)).toMatch(/^This restaurant has 12 orders\./);
    expect(deleteWithOrdersWarning(undefined)).toMatch(/^This restaurant has orders\./);
  });

  it('the variety challenge counts restaurants, not cuisines', () => {
    const progress = { value: 2, percent: 40, completed: false, completedAt: null };
    expect(friendlyProgress({ type: 'CUISINE_VARIETY', target: 5, progress })).toBe('2 of 5 restaurants tried');
  });

  it('go-live button names the whole setup step', () => {
    const checks = [{ key: 'fssai', label: 'FSSAI', detail: '', ok: false, required: true, step: 'legal' }];
    const html = renderToStaticMarkup(createElement(CheckList, { title: 'Required', checks: checks as never, goTo: vi.fn() }));
    expect(html).toContain('Fix in Legal &amp; compliance');
  });

  it('menu schedule shows no internal log name', () => {
    const html = renderToStaticMarkup(createElement(CategorySchedulePanel, { categoryId: 'c', initial: { scheduleEnabled: false, rows: [] }, onClose: vi.fn() }));
    expect(html).toContain('Change history:');
    expect(html).not.toContain('menu.category');
  });

  it.each([{ maxBatchSize: 9 }, { notifyRadiusKm: 99 }, { preferredZones: 'x' }, { breakMode: true, breakUntil: 'x' }, { breakUntil: 'x' }])(
    'rider preference error for %o has no field name', async (body) => {
      const res = await PATCH(json('PATCH', body));
      expect(res.status).toBe(400);
      expect((await res.json()).error).not.toMatch(/maxBatchSize|notifyRadiusKm|preferredZones|breakUntil|array|integer/);
    });

  it('moving a restaurant between brands asks in plain words', async () => {
    const res = await POST(json('POST', { restaurantIds: ['r1'] }) as never, { params: Promise.resolve({ id: 'b1' }) });
    expect(res.status).toBe(409);
    expect((await res.json()).message).toBe('Some restaurants are already in a different brand. Confirm that you want to move them.');
  });
});
