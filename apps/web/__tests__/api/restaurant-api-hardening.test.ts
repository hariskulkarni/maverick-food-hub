/** Restaurant API: auth answers, approval, kitchen role, licence link, offer bounds and mail host. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  session: null as any,
  grant: { role: 'ADMIN', status: 'ACTIVE' },
  orderFind: vi.fn(async (..._a: any[]) => ({ id: 'o1', deliveryOtp: '0000', items: [] })),
  writes: [] as string[],
  testConfig: vi.fn(async () => ({ ok: true })),
  lookup: vi.fn(async (..._a: any[]) => [{ address: '127.0.0.1', family: 4 }]),
}));

vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock('node:dns/promises', () => ({ lookup: h.lookup, default: { lookup: h.lookup } }));
vi.mock('@/server/geocoding', () => ({ searchAddresses: async () => [], reverseGeocode: async () => ({}) }));
vi.mock('@/server/integrations', () => ({ testConfig: h.testConfig, testAndSave: h.testConfig, getConfig: async () => null, disconnect: async () => {} }));
vi.mock('@/server/alerts', () => ({ sendIntegrationAlert: async () => {}, maskCredentials: (c: any) => c }));
vi.mock('@/server/exports', () => ({ invoicePdf: async () => Buffer.from('pdf') }));
vi.mock('@/server/db', () => ({
  prisma: {
    restaurantUser: { findMany: async () => [{ restaurantId: 'A', role: h.grant.role, restaurant: { id: 'A', name: 'A', parentId: null, status: h.grant.status } }] },
    restaurant: { findMany: async () => [] },
    branch: { findFirst: async () => ({ id: 'b1', restaurantId: 'A' }), findMany: async () => [{ id: 'b1', name: 'B', restaurantId: 'A' }] },
    order: { findUnique: async () => ({ branch: { restaurantId: 'A' } }), findFirst: h.orderFind, findMany: async () => [] },
    integrationCredential: { findUnique: async () => null },
    offer: { findFirst: async () => ({ id: 'f1' }) },
    $transaction: async () => { h.writes.push('tx'); return {}; },
  },
}));

const req = (body: unknown = {}, url = 'http://x/api/admin/x') => {
  const u = new URL(url);
  return Object.assign(new Request(u, { method: 'POST', body: JSON.stringify(body) }), { nextUrl: u }) as any;
};
const ctx = (p: Record<string, string>): any => ({ params: Promise.resolve(p) });

beforeEach(() => {
  h.session = { user: { id: 'u1', role: 'ADMIN' } };
  h.grant = { role: 'ADMIN', status: 'ACTIVE' };
  h.writes = [];
  h.orderFind.mockClear();
  h.testConfig.mockClear();
});

describe('signed out is 401, not a crash', () => {
  it.each([
    ['addresses/search', async () => (await import('@/app/api/admin/addresses/search/route')).GET(req())],
    ['addresses/reverse', async () => (await import('@/app/api/admin/addresses/reverse/route')).GET(req())],
    ['challenges', async () => (await import('@/app/api/admin/challenges/route')).GET(req())],
    ['challenges/[id]', async () => (await import('@/app/api/admin/challenges/[id]/route')).PATCH(req(), ctx({ id: 'c' }))],
    ['challenges/[id]/progress', async () => (await import('@/app/api/admin/challenges/[id]/progress/route')).GET(req(), ctx({ id: 'c' }))],
  ] as [string, () => Promise<Response>][])('%s', async (_n, call) => {
    h.session = null;
    expect((await call()).status).toBe(401);
  });
});

it('a restaurant awaiting approval cannot use menu import or export', async () => {
  const { resolveBranchScope } = await import('@/app/api/admin/menu/import/_helpers');
  expect(await resolveBranchScope()).toMatchObject({ branchId: 'b1' });
  h.grant.status = 'PENDING';
  expect(((await resolveBranchScope()) as any).error.status).toBe(403);
});

describe('kitchen login on the order routes', () => {
  beforeEach(() => { h.session = { user: { id: 'k', role: 'KITCHEN' } }; h.grant.role = 'KITCHEN'; });

  it('sees one order without address, rider identity or delivery code', async () => {
    const res = await (await import('@/app/api/admin/orders/[id]/route')).GET(req(), ctx({ id: 'o1' }));
    expect(await res.json()).toEqual({ id: 'o1', items: [] });
    const { include } = h.orderFind.mock.calls[0][0];
    expect(include.address).toBeUndefined();
    expect(include.assignment).toEqual({ select: { status: true } });
  });

  it('cannot pull the admin board or an invoice', async () => {
    expect((await (await import('@/app/api/admin/orders/snapshot/route')).GET()).status).toBe(403);
    const invoice = (await import('@/app/api/admin/orders/[id]/invoice.pdf/route')).GET;
    expect((await invoice(req(), ctx({ id: 'o1' }))).status).toBe(403);
    h.session.user.role = 'ADMIN';
    h.grant.role = 'ADMIN';
    expect((await invoice(req(), ctx({ id: 'o1' }))).status).toBe(200);
  });
});

it('an admin sees one order without the delivery code', async () => {
  const res = await (await import('@/app/api/admin/orders/[id]/route')).GET(req(), ctx({ id: 'o1' }));
  expect(await res.json()).not.toHaveProperty('deliveryOtp');
});

it.each([{ percentOff: 500 }, { flatOff: -5 }, { usageLimit: 0 }])('offer numbers out of range are refused: %j', async (bad) => {
  const create = (await import('@/app/api/admin/offers/route')).POST;
  const edit = (await import('@/app/api/admin/offers/[id]/route')).PATCH;
  expect((await create(req({ name: 'x', type: 'PERCENTAGE', ...bad }))).status).toBe(400);
  expect((await edit(req(bad), ctx({ id: 'f1' }))).status).toBe(400);
  expect(h.writes).toEqual([]);
});

it('a licence scan must be a web link or an uploaded file', async () => {
  const save = (await import('@/app/api/admin/settings/branch/[id]/route')).PATCH;
  expect((await save(req({ fssaiLicenseImageUrl: 'javascript:void(0)' }), ctx({ id: 'b1' }))).status).toBe(400);
  expect(h.writes).toEqual([]);
});

it('the mail server test only connects to public hosts', async () => {
  const config = { host: 'mail.example.com', port: '587', username: 'u', password: 'x', fromEmail: 'a@example.com' };
  const test = (await import('@/app/api/admin/integrations/[provider]/test/route')).POST;
  const save = (await import('@/app/api/admin/integrations/[provider]/route')).PUT;
  expect((await test(req({ config }), ctx({ provider: 'SMTP' }))).status).toBe(422);
  expect((await save(req({ config }), ctx({ provider: 'SMTP' }))).status).toBe(422);
  expect(h.testConfig).not.toHaveBeenCalled();
  h.lookup.mockResolvedValueOnce([{ address: '8.8.8.8', family: 4 }]);
  expect((await test(req({ config }), ctx({ provider: 'SMTP' }))).status).toBe(200);
});
