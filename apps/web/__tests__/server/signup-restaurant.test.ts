/**
 * C8 — the public restaurant-signup route must not overwrite an existing user.
 *
 * Previously `if (existing && existing.role !== Role.ADMIN) return 409` let an
 * existing ADMIN fall through to `prisma.user.update(... passwordHash ...)`, so
 * an unauthenticated POST with any restaurant admin's email silently replaced
 * their password hash — full account takeover. A second restaurant for an
 * existing admin is an authenticated operation (the platform wizard), never a
 * public signup, so the route must 409 whenever the email already exists.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: string[] = [];
const created: any[] = [];
let usersByEmail: Record<string, any> = {};

vi.mock('@/server/http/rate-limit', () => ({
  rateLimit: async () => ({ ok: true })
}));
vi.mock('argon2', () => ({
  default: { hash: async () => 'argon2-hash-of-attacker-password' }
}));
vi.mock('@/server/db', () => {
  const prisma: any = {
    user: {
      findUnique: async ({ where }: any) => usersByEmail[where.email] ?? null,
      update: async ({ where }: any) => {
        calls.push('user.update:' + where.id);
        return { id: where.id, role: 'ADMIN' };
      },
      create: async ({ data }: any) => {
        calls.push('user.create');
        created.push(data);
        return { id: 'u_new', ...data };
      }
    },
    restaurant: {
      findUnique: async () => null,
      create: async ({ data }: any) => (created.push(data), {
        id: 'r1',
        status: data.status,
        slug: data.slug,
        branches: [{ id: 'b1', slug: 'b1' }]
      })
    },
    category: { create: async () => ({ id: 'c1', slug: 'cat-specials' }) },
    menuItem: { create: async () => ({}) },
    $queryRaw: async () => [],
    $transaction: async (fn: any) => fn(prisma)
  };
  return { prisma };
});

import { POST } from '@/app/api/signup/restaurant/route';

const body = (email: string) => ({
  ownerName: 'Someone',
  ownerEmail: email,
  ownerPassword: 'attacker-chosen-pass',
  restaurantName: 'New Place',
  branchName: 'Main',
  line1: '12 Street',
  city: 'BLR',
  contactPhone: '+91 99999 00001',
  fssaiLicenseNumber: '1000 0000 000000',
  fssaiExpiresOn: '2099-03-31',
  menuItems: [{ name: 'Test Dish', price: 100, imageUrl: '' }],
  postalCode: '560001',
  acceptPartnerTerms: true,
  partnerTermsVersion: '2026-12-28'
});

const post = (email: string, over: Record<string, unknown> = {}) =>
  POST(
    new Request('http://x/api/signup/restaurant', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body(email), ...over })
    }) as any
  );

beforeEach(() => {
  calls.length = 0;
  created.length = 0;
  usersByEmail = {};
});

describe('C8: public restaurant signup', () => {
  it('returns 409 and does NOT update an existing ADMIN password', async () => {
    usersByEmail['admin@victim.com'] = { id: 'victim', email: 'admin@victim.com', role: 'ADMIN' };
    const res = await post('admin@victim.com');
    expect(res.status).toBe(409);
    expect(calls).not.toContain('user.update:victim');
  });

  it('still rejects an email already used by a non-admin role (409)', async () => {
    usersByEmail['cust@x.com'] = { id: 'c1', email: 'cust@x.com', role: 'CUSTOMER' };
    const res = await post('cust@x.com');
    expect(res.status).toBe(409);
  });

  it('matches and stores the email in lower case', async () => {
    usersByEmail['admin@victim.com'] = { id: 'victim', email: 'admin@victim.com', role: 'ADMIN' };
    expect((await post(' Admin@Victim.com ')).status).toBe(409);
    expect((await post('Fresh@Owner.com')).status).toBe(200);
    expect(created[0].email).toBe('fresh@owner.com');
  });

  it('refuses a signup without accepted partner terms, and records version and time', async () => {
    expect((await post('a@owner.com', { acceptPartnerTerms: false })).status).toBe(400);
    expect((await post('a@owner.com', { partnerTermsVersion: undefined })).status).toBe(400);
    expect(calls).not.toContain('user.create');
    expect((await post('a@owner.com')).status).toBe(200);
    expect(created[1]).toMatchObject({ partnerTermsVersion: '2026-12-28', partnerTermsAcceptedAt: expect.any(Date), status: 'PENDING' });
  });

  it.each([
    ['fssaiLicenseNumber', { fssaiLicenseNumber: '' }],
    ['fssaiLicenseNumber', { fssaiLicenseNumber: '123' }],
    ['fssaiExpiresOn', { fssaiExpiresOn: '' }],
    ['fssaiExpiresOn', { fssaiExpiresOn: '2020-01-01' }],
    ['fssaiExpiresOn', { fssaiExpiresOn: '2099-02-31' }],
    ['contactPhone', { contactPhone: '' }],
    ['menuItems', { menuItems: [] }],
  ])('names the wrong field: %s %j', async (field, over) => {
    const r = await post('a@owner.com', over);
    expect(r.status).toBe(400);
    const j = await r.json();
    expect(j).toMatchObject({ reason: 'bad_body', error: expect.stringContaining(`${field}: `) });
    expect(j.issues[0].path).toEqual([field]);
    expect(calls).not.toContain('user.create');
  });

  it('refuses a short password, a filled decoy field and a body that is not JSON', async () => {
    expect((await post('a@owner.com', { ownerPassword: 'elevenchars' })).status).toBe(400);
    expect((await post('a@owner.com', { faxNumber: '123' })).status).toBe(400);
    expect((await POST(new Request('http://x/', { method: 'POST', body: '{' }) as any)).status).toBe(400);
    expect(calls).not.toContain('user.create');
    expect((await post('a@owner.com', { faxNumber: '' })).status).toBe(200);
  });

  it('stores the food licence on the branch', async () => {
    expect((await post('a@owner.com')).status).toBe(200);
    expect(created[1].branches.create).toMatchObject({ fssaiLicenseNumber: '10000000000000', fssaiExpiresOn: new Date('2099-03-31') });
  });

  it('creates a brand-new owner for an unused email', async () => {
    const res = await post('fresh@owner.com');
    expect(res.status).toBe(200);
    expect(calls).toContain('user.create');
  });
});
