/** The Flavrly Admin app: refusals at sign-in, and who GET /api/app/admin/session answers and with what. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string; role: string; name?: string | null; email?: string | null } },
  user: null as null | Record<string, unknown>,
  passwordOk: true,
  failures: 0,
  memberships: [] as { restaurantId: string; role: string; restaurant: Record<string, unknown> }[],
  cookie: undefined as string | undefined,
}));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (h.cookie ? { value: h.cookie } : undefined) }) }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('@/server/auth/password', () => ({ passwordMatches: async () => h.passwordOk }));
vi.mock('@/server/2fa', () => ({
  getPlatformSecurity: async () => ({}), isLockedOut: async () => false, lockoutRemainingMs: async () => 0, recordLoginFailure: async () => { h.failures++; },
}));
vi.mock('@/server/user-lookup', () => ({ findUserByEmail: async () => h.user, normalizeEmail: (e: unknown) => String(e ?? '') }));
vi.mock('@/server/user-totp', async (orig) => ({ ...(await orig<typeof import('@/server/user-totp')>()), totpWaitMs: async () => 0 }));
vi.mock('@/server/db', () => ({
  prisma: {
    branch: { findMany: async ({ where }: any) => where.restaurantId.in.map((id: string) => ({ id: `b-${id}`, name: 'Main', restaurantId: id })) },
    restaurantUser: { findMany: async () => h.memberships },
    branchUser: { findMany: async () => [] },
    restaurant: { findMany: async () => [] },
  },
}));

import { POST as precheck } from '@/app/api/auth/staff/precheck/route';
import { GET } from '@/app/api/app/admin/session/route';

const APP = 'FlavrlyAdmin/1.0.0 (Android 15; Phone)';
const BROWSER = 'Mozilla/5.0 (Linux; Android 15) Chrome/130';
const member = (id: string, role = 'ADMIN', status = 'ACTIVE') => ({ restaurantId: id, role, restaurant: { id, name: `R ${id}`, status, approvedAt: null, parentId: null, ownerUserId: 'someone', fssaiNumber: 'private' } });

describe('first step of the sign-in', () => {
  const ask = async (role: string, agent: string) => {
    h.user = { id: 'u', role, email: 'a@example.test', passwordHash: 'x', totpEnabledAt: new Date(), totpSecret: 's' };
    return (await precheck(new Request('http://x', { method: 'POST', headers: { 'user-agent': agent }, body: JSON.stringify({ email: 'a@example.test', password: 'p' }) }) as never)).json();
  };
  beforeEach(() => { h.passwordOk = true; h.failures = 0; });

  it('a kitchen login is told where it works, only in the app and only after the right password', async () => {
    expect(await ask('KITCHEN', APP)).toMatchObject({ ok: false, wrongApp: true, message: expect.stringContaining('kitchen') });
    expect(await ask('KITCHEN', BROWSER)).toEqual({ ok: true, status: 'totp' });
    h.passwordOk = false;
    expect(await ask('KITCHEN', APP)).toEqual({ ok: false });
  });
  it('the kitchen app takes kitchen logins only', async () => {
    const KITCHEN_APP = 'FlavrlyKitchen/1.0.0 (Android 15; Tablet)';
    expect(await ask('KITCHEN', KITCHEN_APP)).toEqual({ ok: true, status: 'totp' });
    for (const role of ['ADMIN', 'SUPER_ADMIN']) expect(await ask(role, KITCHEN_APP)).toMatchObject({ ok: false, wrongApp: true, message: expect.stringContaining('Flavrly Admin app') });
    h.passwordOk = false;
    expect(await ask('ADMIN', KITCHEN_APP)).toEqual({ ok: false });
  });
  it.each(['CUSTOMER', 'RIDER'])('%s gets the same plain no as a wrong password, and it counts as a failure', async (role) => {
    expect(await ask(role, APP)).toEqual({ ok: false });
    expect(h.failures).toBe(1);
  });
  it.each(['ADMIN', 'SUPER_ADMIN', 'QA'])('%s goes on to the code', async (role) => {
    expect(await ask(role, APP)).toEqual({ ok: true, status: 'totp' });
  });
});

describe('GET /api/app/admin/session', () => {
  beforeEach(() => { h.cookie = undefined; h.memberships = [member('A'), member('B')]; h.session = { user: { id: 'u', role: 'ADMIN', name: 'N', email: 'a@example.test' } }; });

  it('401 without a session, 403 for accounts of other apps', async () => {
    h.session = null;
    expect((await GET()).status).toBe(401);
    for (const role of ['CUSTOMER', 'RIDER', 'KITCHEN']) {
      h.session = { user: { id: 'u', role } };
      expect((await GET()).status).toBe(403);
    }
  });

  it('a restaurant admin: exactly the agreed shape, no other fields', async () => {
    h.cookie = 'B';
    const res = await GET();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      id: 'u', name: 'N', email: 'a@example.test', role: 'ADMIN', can: [],
      restaurants: [{ id: 'A', name: 'R A', branches: [{ id: 'b-A', name: 'Main' }] }, { id: 'B', name: 'R B', branches: [{ id: 'b-B', name: 'Main' }] }],
      activeRestaurantId: 'B',
    });
  });

  it("somebody else's restaurant in the cookie is ignored", async () => {
    h.cookie = 'X';
    expect((await (await GET()).json()).activeRestaurantId).toBe('A');
  });

  it('kitchen-only, waiting and suspended restaurants are not offered, and one of them as the active one is null', async () => {
    h.memberships = [member('K', 'KITCHEN'), member('P', 'ADMIN', 'PENDING'), member('S', 'ADMIN', 'SUSPENDED'), member('A')];
    const me = await (await GET()).json();
    expect(me.restaurants.map((r: { id: string }) => r.id)).toEqual(['A']);
    expect(me.activeRestaurantId).toBeNull();
  });

  it('a platform account gets its capabilities and no restaurants', async () => {
    h.session = { user: { id: 'u', role: 'QA' } };
    expect(await (await GET()).json()).toMatchObject({ role: 'QA', can: expect.arrayContaining(['platform:view', 'qa:test']), restaurants: [], activeRestaurantId: null });
  });
});
