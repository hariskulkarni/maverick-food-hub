/** Pages guard themselves: middleware trusts the cookie, and a layout does not stop page data from being sent. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string },
  memberRole: 'ADMIN',
  queries: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
}));
vi.mock('@/server/db', () => ({
  prisma: new Proxy({}, {
    get: (_t, model: string) => new Proxy({}, {
      get: (_m, op: string) => async (args: any) => {
        h.queries.push({ model, op, args });
        if (`${model}.${op}` in h.rows) return h.rows[`${model}.${op}`];
        if (op === 'findMany' || op === 'groupBy') return [];
        if (op === 'count') return 0;
        return op === 'aggregate' ? { _sum: {}, _avg: {}, _count: 0 } : null;
      },
    }),
  }),
}));
vi.mock('@/server/auth', () => ({ auth: async () => (h.user ? { user: h.user } : null) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { can, pageGateFor, ALL_CAPABILITIES, ROLE_CAPABILITIES } from '@/server/permissions';
import PayoutsPage from '@/app/platform/rider-payouts/page';
import DashboardPage from '@/app/platform/page';
import TeamPage from '@/app/admin/team/page';
import ChallengesPage from '@/app/admin/challenges/page';
import PlatformChallengesPage from '@/app/platform/challenges/page';
import SettingsPage from '@/app/admin/settings/page';
import MyOrdersPage from '@/app/(customer)/orders/page';
import BrandPage from '@/app/(customer)/brand/[slug]/page';
import ReviewsPage from '@/app/(customer)/r/[slug]/reviews/page';

const APP = path.join(__dirname, '../../src/app');
const files = (dir: string) => (readdirSync(path.join(APP, dir), { recursive: true }) as string[])
  .filter((f) => f.endsWith('.tsx')).map((f) => ({ file: `${dir}/${f}`, src: readFileSync(path.join(APP, dir, f), 'utf8') }));

const RESTAURANT = { id: 'r1', slug: 'r1', name: 'Test Kitchen', status: 'ACTIVE', parentId: null, pan: 'FAKEPAN', gstin: 'FAKEGST', bankAccountLast4: '0000', commissionPct: 15 };
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return e instanceof Response ? e.status : String((e as any)?.digest ?? e); } };
const read = (model: string) => h.queries.filter((q) => q.model === model);
/** Props of the first element of this component in a rendered tree. */
function propsOf(node: any, name: string): any {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) { for (const n of node) { const p = propsOf(n, name); if (p) return p; } return undefined; }
  if (node.type?.name === name) return node.props;
  for (const v of Object.values(node.props ?? {})) { const p = propsOf(v, name); if (p) return p; }
  return undefined;
}

beforeEach(() => {
  h.queries.length = 0;
  h.user = null;
  h.memberRole = 'ADMIN';
  h.rows = {};
});
const member = (role: string) => {
  h.user = { id: 'u1', role: 'ADMIN' };
  h.rows['restaurantUser.findMany'] = [{ role, restaurantId: 'r1', restaurant: RESTAURANT }];
};

describe('every page that loads data checks the caller itself', () => {
  it('platform: with at least the capability the middleware asks for', () => {
    const pages = files('platform').filter((p) => p.file.endsWith('page.tsx') && p.src.includes('@/server/'));
    expect(pages.length).toBeGreaterThan(40);
    for (const { file, src } of pages) {
      if (/requireSuperAdmin\(\)|superAdmin2faSession\(\)|observabilityPageDenial\(\)/.test(src)) continue;
      const gate = pageGateFor(`/${file.replace(/\/?page\.tsx$/, '')}`);
      const cap = (src.match(/requireCapability\('([\w:]+)'\)/) ?? src.match(/can\(session\.user\.role, '([\w:]+)'\)/))?.[1];
      expect(ALL_CAPABILITIES, `${file} has no guard of its own`).toContain(cap);
      // Nobody passes the page's check who fails the middleware's.
      for (const role of Object.keys(ROLE_CAPABILITIES)) if (can(role, cap as any)) expect(can(role, gate), `${file} ${role}`).toBe(true);
    }
  });
  it('admin: with the membership role, never plain membership', () => {
    for (const { file, src } of files('admin')) {
      expect(src, file).not.toMatch(/\brequire(Managed)?Restaurant\(\)/);
      if (file.endsWith('page.tsx') && src.includes('@/server/db')) expect(src, file).toMatch(/requireTenantAdmin\(\)|activeMembership\(\)|requirePgRestaurantAdmin/);
    }
  });
});

describe('a refused caller reads nothing', () => {
  it('platform page: signed out, demoted or wrong role', async () => {
    for (const user of [null, { id: 'u1', role: 'CUSTOMER' }, { id: 'u1', role: 'GUEST' }]) {
      h.user = user;
      expect(await status(PayoutsPage())).toBe(403);
    }
    expect(h.queries).toEqual([]);
  });
  it('admin page: a kitchen member does not load staff rows, an admin does', async () => {
    member('KITCHEN');
    expect(await status(TeamPage())).toBe(403);
    const before = read('restaurantUser').length;
    member('ADMIN');
    await status(TeamPage());
    expect(read('restaurantUser').length).toBeGreaterThan(before);
  });
  it('dashboard: customer names only for roles that may see orders', async () => {
    const lists = () => read('order').filter((q) => q.op === 'findMany' && q.args.include);
    h.user = { id: 'u1', role: 'DEVELOPER' };
    await DashboardPage();
    expect(lists()).toEqual([]);
    h.user = { id: 'u1', role: 'ADMIN_ASSIST' };
    await DashboardPage();
    expect(lists()[0].args.include.customer).toEqual({ select: { name: true, phone: true } });
  });
  it('dashboard: money totals are neither read nor shown to a developer', async () => {
    const at = new Date();
    h.rows['order.findMany'] = [{ id: 'o1', code: 'X1', status: 'DELIVERED', placedAt: at, total: 98765, customer: { name: 'C' }, branch: { restaurant: { name: 'Test Kitchen', logoUrl: null } } }];
    h.rows['order.aggregate'] = { _sum: { total: 98765 }, _count: 1 };
    h.rows['order.groupBy'] = [{ branchId: 'b1', _sum: { total: 98765 }, _count: 1 }];
    h.rows['branch.findMany'] = [{ id: 'b1', restaurant: { id: 'r1', name: 'Test Kitchen', slug: 'r1', logoUrl: null } }];
    const show = async (role: string) => { h.user = { id: 'u1', role }; h.queries.length = 0; return JSON.stringify(await DashboardPage(), (k, v) => (k === 'type' || k === 'icon' ? undefined : v)); };
    const dev = await show('DEVELOPER');
    expect(dev).not.toMatch(/98,765|98765|GMV/);
    expect(dev).toContain('Test Kitchen');
    expect(read('order').filter((q) => q.op === 'aggregate')).toEqual([]);
    expect(await show('SUPER_ADMIN')).toMatch(/98,765/);
  });
});

describe('what a page loads and sends', () => {
  it('challenges: only this restaurant, counters included', async () => {
    member('ADMIN');
    await ChallengesPage();
    expect(read('challenge')[0].args.where).toEqual({ restaurantId: 'r1' });
    for (const q of [...read('challengeReward'), ...read('challengeProgress')]) expect(q.args.where.challenge).toEqual({ restaurantId: 'r1' });
  });
  it('platform challenges: super admins only, every challenge, with the write buttons', async () => {
    for (const role of ['ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST', 'ADMIN', 'CUSTOMER']) {
      h.user = { id: 'u1', role };
      expect(await status(PlatformChallengesPage()), role).toBe(403);
    }
    expect(h.queries).toEqual([]);
    h.user = { id: 'u1', role: 'SUPER_ADMIN' };
    const props = propsOf(await PlatformChallengesPage(), 'ChallengesClient');
    expect(props.canManage).toBe(true);
    expect(read('challenge')[0].args.where).toEqual({});
  });
  it('settings: the branding form gets no tax, bank or commission fields', async () => {
    member('ADMIN');
    const { restaurant } = propsOf(await SettingsPage(), 'BrandingForm');
    expect(restaurant.name).toBe('Test Kitchen');
    expect(Object.keys(restaurant).filter((k) => ['pan', 'gstin', 'bankAccountLast4', 'commissionPct'].includes(k))).toEqual([]);
  });
  it('my orders: feedback comes without staff ids or the flag reason', async () => {
    h.user = { id: 'c1', role: 'CUSTOMER' };
    await MyOrdersPage();
    const { select } = read('order')[0].args.include.feedback;
    expect(select.comment).toBe(true);
    expect(select.moderatedByUserId ?? select.replyByUserId ?? select.flagReason).toBeUndefined();
  });
  it('reviews: a restaurant that is not live has no public page', async () => {
    h.rows['restaurant.findUnique'] = { id: 'r1', name: 'Test Kitchen', status: 'PENDING' };
    expect(String(await status(ReviewsPage({ params: Promise.resolve({ slug: 'r1' }) })))).toContain('404');
    expect(read('orderFeedback')).toEqual([]);
  });
  it('brand: a deactivated brand has no public page', async () => {
    const open = (state: string) => {
      h.rows['brand.findUnique'] = { id: 'b1', slug: 'b1', name: 'Test Brand', status: state, restaurants: [] };
      return status(BrandPage({ params: Promise.resolve({ slug: 'b1' }) }));
    };
    expect(await open('ACTIVE')).toBe(200);
    expect(String(await open('SUSPENDED'))).toContain('404');
  });
});
