/** The app's own GET routes for settings, team and the guided setup, and the reading of a zone file. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ gate: null as unknown, branches: vi.fn(), members: vi.fn(), setup: vi.fn(), noDelivery: vi.fn(async () => [{ id: 'b1', name: 'Main' }]) }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: async () => m.gate }));
vi.mock('@/server/db', () => ({ prisma: { branch: { findMany: m.branches }, restaurantUser: { findMany: m.members } } }));
vi.mock('@/server/admin-dashboard', () => ({ branchesWithoutDelivery: m.noDelivery }));
vi.mock('@/server/onboarding-data', () => ({ onboardingData: m.setup }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));

import { NextRequest } from 'next/server';
import { GET as settings } from '@/app/api/app/admin/settings/route';
import { GET as setup } from '@/app/api/app/admin/settings/setup/route';
import { POST as zoneFile } from '@/app/api/app/admin/settings/zone-file/route';
import { GET as team } from '@/app/api/app/admin/team/route';

const read = (json: unknown) => zoneFile(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(json) }));
const restaurant = {
  id: 'r1', slug: 'spice', name: 'Spice', ownerUserId: 'u1', pan: 'SECRET', gstin: 'SECRET', bankAccountLast4: 'SECRET', commissionPct: 'SECRET', storefrontConfig: null,
  autoAcceptOrders: true, reservationDeposit: '150', reservationDiscountPct: 5, reservationDurationMin: 90,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.gate = restaurant;
  m.branches.mockResolvedValue([{
    id: 'b1', name: 'Main', isActive: true, baseDeliveryFee: '40', perKmDeliveryFee: '8', packagingFee: '0', taxRatePct: 5, hours: [{ id: 'SECRET', dayOfWeek: 0, openMin: 660, closeMin: 1380 }],
    fssaiLicenseNumber: null, fssaiIssuedOn: null, fssaiRenewedOn: null, fssaiExpiresOn: new Date('2020-01-31'), fssaiCheckedOn: null, pausedById: 'SECRET', _count: { menuItems: 3, orders: 2, riders: 1 },
  }]);
  m.members.mockResolvedValue([
    { role: 'ADMIN', user: { id: 'u1', name: 'Asha', email: 'a@x.test', suspendedAt: null } },
    { role: 'KITCHEN', user: { id: 'u2', name: 'Ravi', email: 'r@x.test', suspendedAt: new Date() } },
  ]);
});

describe('app routes of the settings', () => {
  it('pass on the refusal of the gate and load nothing', async () => {
    for (const status of [401, 403]) {
      m.gate = Response.json({ error: 'no' }, { status });
      for (const call of [settings, setup, team, () => read({ text: '{}' })]) expect((await call()).status).toBe(status);
    }
    for (const load of [m.branches, m.members, m.setup]) expect(load).not.toHaveBeenCalled();
  });

  it('settings: only the own branches, with plain numbers and days, without tax numbers or the commission', async () => {
    const r = await settings();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(m.branches).toHaveBeenCalledWith(expect.objectContaining({ where: { restaurantId: 'r1' } }));
    const body = JSON.parse(text);
    expect(body).toMatchObject({
      restaurant: { slug: 'spice' }, orderFlow: { autoAcceptOrders: true, reservationDeposit: 150 },
      branches: [{ id: 'b1', noDelivery: true, baseDeliveryFee: 40, fssaiExpiresOn: '2020-01-31', licence: { state: 'expired', needsAttention: true }, counts: { menuItems: 3, orders: 2, riders: 1 } }],
    });
    expect(body.storefront.hero.width).toBeTruthy();
    for (const list of Object.values(body.choices) as { id: string; label: string }[][]) for (const c of list) expect(c.label).toBeTruthy();
  });

  it('team: the members of this restaurant, who owns it and who is suspended', async () => {
    const r = await team();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(m.members).toHaveBeenCalledWith(expect.objectContaining({ where: { restaurantId: 'r1' } }));
    const body = await r.json();
    expect(body.signInUrl).toMatch(/\/r\/spice\/staff$/);
    expect(body.staff).toEqual([
      { id: 'u1', name: 'Asha', email: 'a@x.test', role: 'ADMIN', isOwner: true, suspended: false },
      { id: 'u2', name: 'Ravi', email: 'r@x.test', role: 'KITCHEN', isOwner: false, suspended: true },
    ]);
  });

  it('setup: the steps of the page for this restaurant, with the choices each step offers', async () => {
    m.setup.mockResolvedValue({ storefront: { big: 1 }, qrCode: 'ABC' });
    const r = await setup();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(m.setup).toHaveBeenCalledWith(restaurant);
    const body = await r.json();
    expect(body.qr.url).toMatch(/\/qr\/ABC$/);
    expect(body.qr.image).toMatch(/^data:image\/png;base64,/);
    expect(body.storefront).toBeUndefined();
    expect(body.stepList.map((s: { key: string }) => s.key)).toContain('golive');
    expect(body.menuTemplates[0].items[0].price).toBeGreaterThan(0);
    expect(body.deliveryPresets).toHaveLength(3);
  });

  it('zone file: the areas, or what is wrong with the file', async () => {
    const ring = [[80.4, 16.3], [80.5, 16.3], [80.5, 16.4], [80.4, 16.3]];
    const good = await read({ text: JSON.stringify({ type: 'Feature', properties: { name: 'East' }, geometry: { type: 'Polygon', coordinates: [ring] } }) });
    expect(await good.json()).toMatchObject({ zones: [{ name: 'East', type: 'POLYGON' }], problems: [] });
    for (const bad of [{}, { text: 'hello' }, { text: 'x'.repeat(1_000_001) }]) expect((await read(bad)).status).toBe(400);
  });
});
