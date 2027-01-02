/** Coupons, campaigns, challenges and the signup bonus in the staff app: who is refused, and that the app's forms follow the website's rules. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  shop: null as unknown, superAdmin: null as unknown, campaigns: vi.fn(), report: vi.fn(), poster: vi.fn(), challenges: vi.fn(), platform: vi.fn(), bonus: vi.fn(),
}));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => m.shop }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => m.superAdmin }));
vi.mock('@/server/coupon-campaigns', () => ({ loadCampaigns: m.campaigns, loadCampaignReport: m.report, loadCampaignPoster: m.poster, readRange: (v: string | null) => v ?? '30d' }));
vi.mock('@/app/admin/challenges/load-challenges', () => ({ loadChallenges: m.challenges, loadPlatformChallenges: m.platform }));
vi.mock('@/server/signup-bonus-screen', () => ({ loadSignupBonusScreen: m.bonus }));

import { NextRequest } from 'next/server';
import { GET as campaigns } from '@/app/api/app/admin/coupons/campaigns/route';
import { GET as report } from '@/app/api/app/admin/coupons/campaigns/[id]/report/route';
import { GET as poster } from '@/app/api/app/admin/coupons/campaigns/[id]/poster/route';
import { GET as ownChallenges } from '@/app/api/app/admin/challenges/route';
import { GET as allChallenges } from '@/app/api/app/admin/rewards/challenges/route';
import { GET as bonus } from '@/app/api/app/admin/rewards/signup-bonus/route';
import { codeText, couponNumbers } from '@/app/api/admin/coupons/_schema';
import * as app from '../../../admin-native/lib/coupons';
import * as rewards from '../../../admin-native/lib/coupons-rewards';

const ctx = { params: Promise.resolve({ id: 'c1' }) };
const getReport = () => report(new NextRequest('http://x/?range=7d'), ctx);
const getPoster = () => poster(new NextRequest('http://x/'), ctx);

beforeEach(() => {
  vi.clearAllMocks();
  m.shop = { id: 'r1', slug: 'spice', name: 'Spice', brandId: 'b1' };
  m.superAdmin = { user: { id: 'u1' } };
  m.campaigns.mockResolvedValue({ campaigns: [], kpis: {} });
  m.challenges.mockResolvedValue({ challenges: [{ id: 'own' }], rewardsThisMonth: 2 });
  m.platform.mockResolvedValue([{ id: 'all' }]);
  m.bonus.mockResolvedValue({ config: {}, stats: {}, recentGrants: [] });
});

describe('routes', () => {
  it('pass on the refusal and load nothing', async () => {
    for (const status of [401, 403]) {
      m.shop = m.superAdmin = Response.json({ error: 'no' }, { status });
      for (const call of [campaigns, getReport, getPoster, ownChallenges, allChallenges, bonus]) expect((await call()).status).toBe(status);
    }
    for (const load of [m.campaigns, m.report, m.poster, m.challenges, m.platform, m.bonus]) expect(load).not.toHaveBeenCalled();
  });
  it('ask only for the own restaurant, and never let an answer be stored', async () => {
    m.report.mockResolvedValue({ name: 'x' });
    m.poster.mockResolvedValue({ name: 'x' });
    for (const call of [campaigns, getReport, getPoster, ownChallenges, allChallenges, bonus]) {
      const res = await call();
      expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
    }
    expect(m.campaigns).toHaveBeenCalledWith('r1');
    expect(m.report).toHaveBeenCalledWith('r1', 'c1', '7d');
    expect(m.poster).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 'c1');
    expect(m.challenges.mock.calls).toEqual([[{ restaurantId: 'r1' }], [{}]]);
    expect(await (await ownChallenges()).json()).toEqual({ challenges: [{ id: 'own' }, { id: 'all' }], rewardsThisMonth: 2 });
  });
  it('a campaign of another restaurant does not exist', async () => {
    m.report.mockResolvedValue(null);
    m.poster.mockResolvedValue(null);
    expect([(await getReport()).status, (await getPoster()).status]).toEqual([404, 404]);
  });
});

describe('coupon form', () => {
  const draft = { ...app.couponDraft(), code: 'DIWALI20' };
  it('sends what the server accepts', () => {
    expect(app.couponErrors(draft)).toEqual({});
    const body = app.couponBody({ ...draft, kind: 'PERCENT', percent: '12.5', cap: '', total: '', rule: 'AFTER', n: '3', description: 'Thanks' });
    expect(body).toMatchObject({ code: 'DIWALI20', description: '[AFTER:3] Thanks', flatOff: null, percentOff: 12.5, maxDiscount: null, usageLimit: null, perUserLimit: 1 });
    expect(codeText.safeParse(body.code).success).toBe(true);
    for (const k of Object.keys(couponNumbers) as (keyof typeof couponNumbers)[]) expect(couponNumbers[k].safeParse(body[k]).success, k).toBe(true);
  });
  it('refuses what the server would refuse', () => {
    const bad = (d: Partial<app.CouponDraft>) => Object.keys(app.couponErrors({ ...draft, ...d }));
    expect(bad({ code: 'A' })).toEqual(['code']);
    expect(bad({ flat: '0' })).toEqual(['flat']);
    expect(bad({ flat: '1,5' })).toEqual(['flat']);
    expect(bad({ kind: 'PERCENT', percent: '101' })).toEqual(['percent']);
    expect(bad({ perUser: '', total: '0' })).toEqual(['perUser', 'total']);
    expect(bad({ from: '2027-01-02T00:00:00Z', to: '2027-01-01T00:00:00Z' })).toEqual(['to']);
  });
  it('a saved coupon comes back unchanged', () => {
    const saved = { id: 'x', code: 'A-1', description: '[FIRST_ORDER] Hello', flatOff: '50', percentOff: null, minOrderAmount: '250', maxDiscount: null, usageLimit: 1000, usedCount: 4, perUserLimit: 1, validFrom: '2026-12-31T18:30:00.000Z', validTo: null, isActive: false };
    const { id: _id, usedCount: _used, ...rest } = saved;
    expect(app.couponBody(app.couponDraft(saved))).toEqual({ ...rest, flatOff: 50, minOrderAmount: 250 });
  });
  it('makes a welcome code that the server accepts', () => {
    expect(app.welcomeCode('Spice & Co. Biryani')).toBe('WELCOME50-SPICECOB');
    expect(app.welcomeCode('మసాలా')).toBe('WELCOME50');
  });
});

it('campaign form: everything for a new one, only the changeable part later', () => {
  const d = { ...app.campaignDraft(), name: 'Diwali', prefix: 'EATIN', value: '20' };
  expect(app.campaignErrors(d, true)).toEqual({});
  expect(app.campaignErrors({ ...d, prefix: 'E', value: '120' }, true)).toHaveProperty('value');
  expect(app.campaignErrors({ ...d, prefix: '', value: '' }, false)).toEqual({});
  expect(Object.keys(app.campaignBody(d, false)).sort()).toEqual(['description', 'distributedCount', 'name', 'status']);
  expect(app.campaignBody(d, true)).toMatchObject({ codePrefix: 'EATIN', channel: 'DINE_IN_TO_ONLINE', discountValue: 20, maxUses: null, perUserLimit: 1 });
});

it('poster: names cannot add markup, and only the words of the app are translated', () => {
  const p: app.Poster = {
    restaurantName: 'Spice', name: '<img src=x>', channel: 'DINE_IN_TO_ONLINE', discountType: 'PERCENTAGE', discountValue: 20, maxDiscount: 100, minOrderAmount: 250, perUserLimit: 1, validFrom: '2027-01-01T00:00:00Z', expiresAt: null,
    code: 'EATIN2042', url: 'https://x.test/r/spice?code=EATIN2042', qr: 'data:image/png;base64,AAAA', brand: 'Flavrly', site: 'x.test',
  };
  const html = app.posterHtml(p, (s) => `T:${s}`);
  expect(html).not.toContain('<img src=x>');
  expect(html).toContain('T:Get 20% off (max ₹100) your next order');
  expect(html).toContain('T:Limit 1 use per customer.');
  expect(html).toContain('>EATIN2042<');
});

it('challenge form', () => {
  const d = { ...rewards.challengeDraft(), name: 'Five orders' };
  const bad = (x: Partial<rewards.ChallengeDraft>) => Object.keys(rewards.challengeErrors({ ...d, ...x }));
  expect(bad({})).toEqual([]);
  expect(bad({ window: 'CUSTOM' })).toEqual(['to']);
  expect(bad({ target: '10001', days: '366', from: null })).toEqual(['target', 'from', 'days']);
  expect(bad({ reward: 'PERCENT_OFF', value: '101' })).toEqual(['value']);
  expect(bad({ reward: 'FREE_DELIVERY', value: '' })).toEqual([]);
  expect(rewards.challengeBody({ ...d, reward: 'FREE_DELIVERY', cap: '5' })).toMatchObject({ rewardValue: 0, rewardMaxDiscount: null, totalLimit: null, target: 5 });
  expect(rewards.costText({ ...d, reward: 'PERCENT_OFF', value: '10', cap: '50' })).toContain('₹5,000');
});

it('signup bonus form: the automatic limit per order stays automatic', () => {
  const config = { isActive: true, totalAmount: '100', splitCount: 3, perOrderCap: '33.33', minOrderValue: null, phoneCheckEnabled: true, ipCheckEnabled: true, deviceCheckEnabled: false, validityDays: 90 };
  const d = rewards.bonusDraft(config);
  expect(rewards.bonusErrors(d)).toEqual({});
  expect(rewards.bonusBody(d, false)).toEqual({ ...config, totalAmount: 100, perOrderCap: null });
  expect(rewards.bonusSums({ ...d, orders: '5', cap: '15' })).toEqual({ perOrder: 15, orders: 5, most: 75, lost: 25 });
  expect(rewards.bonusErrors({ ...d, cap: '101', orders: '21' })).toEqual({ orders: expect.any(String), cap: expect.any(String) });
});
