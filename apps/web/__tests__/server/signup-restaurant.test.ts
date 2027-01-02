/**
 * C8 — the public restaurant-signup route must not overwrite an existing user.
 *
 * Previously `if (existing && existing.role !== Role.ADMIN) return 409` let an
 * existing ADMIN fall through to `prisma.user.update(... passwordHash ...)`, so
 * an unauthenticated POST with any restaurant admin's email silently replaced
 * their password hash — full account takeover. A second restaurant for an
 * existing admin is an authenticated operation (the platform wizard), never a
 * public signup, so the route changes nothing whenever the email already exists.
 * With an email provider the answer is the same as for a new address and only the
 * mailbox is told; without one it is still 409, or a real owner's form would vanish.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const emails: any[] = [];
const mail = { fails: false };
let raceFor: '' | 'email' | 'slug' = '';
vi.mock('@/server/notifications', async (orig) => ({ ...(await orig<typeof import('@/server/notifications')>()), notify: { email: async (a: any) => { if (mail.fails) throw new Error('no provider'); emails.push(a); return { ok: true }; } },
}));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));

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
        if (raceFor === 'email') usersByEmail[data.email] = { id: 'winner' };
        if (raceFor) throw Object.assign(new Error('unique'), { code: 'P2002' });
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

import { createHash } from 'node:crypto';
import { redactSecretLinks } from '@/server/notifications';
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
  emails.length = 0;
  raceFor = '';
});

describe('C8: public restaurant signup', () => {
  beforeEach(() => { vi.stubEnv('NOTIFIER_EMAIL', 'smtp'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('without an email provider, tells a known address that no application was made', async () => {
    for (const provider of ['', 'mock']) {
      vi.stubEnv('NOTIFIER_EMAIL', provider);
      vi.stubEnv('EMAIL_PROVIDER', '');
      vi.stubEnv('SMTP_HOST', '');
      usersByEmail['cust@x.com'] = { id: 'c1', email: 'cust@x.com', role: 'CUSTOMER' };
      const r = await post('cust@x.com');
      expect(r.status).toBe(409);
      expect(await r.text()).toMatch(/no application was made/);
    }
    expect(created).toEqual([]);
  });

  it('makes nothing for an existing ADMIN and does NOT update the password', async () => {
    usersByEmail['admin@victim.com'] = { id: 'victim', email: 'admin@victim.com', role: 'ADMIN' };
    await post('admin@victim.com');
    expect(calls).toEqual([]);
    expect(created).toEqual([]);
  });

  it('makes nothing for an email already used by a non-admin role', async () => {
    usersByEmail['cust@x.com'] = { id: 'c1', email: 'cust@x.com', role: 'CUSTOMER' };
    await post('cust@x.com');
    expect(calls).toEqual([]);
    expect(created).toEqual([]);
  });

  it('answers a known and a new address the same; only the mailbox learns which it was', async () => {
    usersByEmail['cust@x.com'] = { id: 'c1', email: 'cust@x.com', role: 'CUSTOMER' };
    const seen = async (r: Response) => ({ status: r.status, body: await r.text(), type: r.headers.get('content-type') });
    const known = await seen(await post('cust@x.com'));
    expect(await seen(await post('fresh@owner.com'))).toEqual(known);
    expect(known).toMatchObject({ status: 200, body: '{"ok":true}' });
    await vi.waitFor(() => expect(emails).toHaveLength(2));
    const to = (e: string) => emails.find((m) => m.to === e);
    expect(to('cust@x.com').body).toMatch(/already has an account/);
    expect(to('cust@x.com').body).not.toContain('token=');
    // Hashed at rest, and template 'password-reset' keeps the link out of the journal.
    const raw = /confirm-email\?token=([\w-]{43})/.exec(to('fresh@owner.com').body)![1];
    const row = created[0].emailConfirmation.create;
    expect(row.tokenHash).toBe(createHash('sha256').update(raw).digest('hex'));
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 24 * 3600_000);
    expect(redactSecretLinks(to('fresh@owner.com').template, to('fresh@owner.com').body)).not.toContain(raw);
    // Text a stranger typed is never mailed on.
    for (const m of emails) expect(m.body).not.toContain('New Place');
  });

  it('works when no email can be sent', async () => {
    usersByEmail = {};
    mail.fails = true;
    expect((await post('fresh@owner.com')).status).toBe(200);
    expect(calls).toContain('user.create');
    mail.fails = false;
  });

  it('losing a race for the address gives the same answer; losing one for the name says so', async () => {
    raceFor = 'email';
    expect((await post('fresh@owner.com')).status).toBe(200);
    raceFor = 'slug';
    const r = await post('other@owner.com');
    expect(r.status).toBe(409);
    expect(await r.text()).toMatch(/restaurant name/);
  });

  it('matches and stores the email in lower case', async () => {
    usersByEmail['admin@victim.com'] = { id: 'victim', email: 'admin@victim.com', role: 'ADMIN' };
    await post(' Admin@Victim.com ');
    expect(created).toEqual([]);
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
    ['fssaiExpiresOn', { fssaiExpiresOn: '2099-02-31', fssaiCheckedOn: '2026-12-30' }],
    ['fssaiExpiresOn', { fssaiExpiresOn: '', fssaiCheckedOn: '2099-01-01' }],
    ['contactPhone', { contactPhone: '' }],
    ['menuItems', { menuItems: [] }],
  ])('names the wrong field: %s %j', async (field, over) => {
    const r = await post('a@owner.com', over);
    expect(r.status).toBe(400);
    const j = await r.json();
    expect(j.reason).toBe('bad_body');
    expect(j.error).toContain(j.issues[0].message); // a full sentence stands alone; `issues` names the field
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
    expect(created[1].branches.create).toMatchObject({ fssaiLicenseNumber: '10000000000000', fssaiExpiresOn: new Date('2099-03-31'), fssaiCheckedOn: null });
    expect((await post('b@owner.com', { fssaiExpiresOn: '', fssaiCheckedOn: '2026-12-30' })).status).toBe(200);
    expect(created.at(-1).branches.create).toMatchObject({ fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-30') });
  });

  it('creates a brand-new owner for an unused email', async () => {
    const res = await post('fresh@owner.com');
    expect(res.status).toBe(200);
    expect(calls).toContain('user.create');
  });
});
