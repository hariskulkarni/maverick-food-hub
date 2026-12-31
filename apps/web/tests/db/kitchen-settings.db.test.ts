/** Kitchen & KOT settings on real Postgres: saving, tenant isolation, and living next to the storefront design. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } }, active: undefined as string | undefined }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (h.active ? { value: h.active } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

import { NextRequest } from 'next/server';
import { PATCH as saveKitchen } from '@/app/api/admin/storefront/kitchen/route';
import { PATCH as saveDesign } from '@/app/api/admin/storefront/route';
import { GET as kotGET } from '@/app/api/admin/orders/[id]/kot/route';
import { GET as snapshotGET } from '@/app/api/kitchen/orders/route';
import { kitchenSettingsOf, parseKitchenSettings } from '@/lib/kitchen-settings';
import { makeAccount as newAccount, prisma, uid } from './fixtures';

const makeAccount = async () => {
  const a = await newAccount();
  await prisma.restaurant.update({ where: { id: a.restaurant.id }, data: { status: 'ACTIVE' } }); // approved by Flavrly
  return a;
};
const patch = (route: typeof saveKitchen, body: unknown) =>
  route(new NextRequest('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }));
const stored = async (id: string) => (await prisma.restaurant.findUniqueOrThrow({ where: { id } })).storefrontConfig as Record<string, any> | null;
const as = (id: string, role = 'ADMIN') => { h.session = { user: { id, role } }; };
const mine = parseKitchenSettings({ sounds: { newOrder: { tone: 'alarm', repeat: 10 } }, ticket: { header: 'Counter 2', copies: 2 } });

beforeEach(() => { h.session = null; h.active = undefined; });

describe('kitchen settings', () => {
  it('saves for the own restaurant only, and a design save keeps them', async () => {
    const [a, b] = [await makeAccount(), await makeAccount()];
    const A = a.restaurant.id, B = b.restaurant.id;
    const owner = a.restaurant.ownerUserId!;

    expect((await patch(saveKitchen, { restaurantId: A, settings: mine })).status).toBe(401);
    as(owner);
    h.active = B; // a forged restaurant cookie changes nothing
    expect((await patch(saveKitchen, { restaurantId: B, settings: mine })).status).toBe(409);
    expect(await stored(B)).toBeNull();
    expect((await patch(saveKitchen, { restaurantId: A })).status).toBe(400);
    expect((await patch(saveKitchen, { restaurantId: A, settings: { screen: { yellowMin: 9, redMin: 3 } } })).status).toBe(400);
    expect(await stored(A)).toBeNull();

    expect((await patch(saveKitchen, { restaurantId: A, settings: mine })).status).toBe(200);
    expect(kitchenSettingsOf(await stored(A))).toEqual(mine);

    expect((await patch(saveDesign, { config: { branding: { tagline: 'Fresh daily' }, kitchen: 'ignored' } })).status).toBe(200);
    let c = await stored(A);
    expect(c!.branding.tagline).toBe('Fresh daily');
    expect(kitchenSettingsOf(c)).toEqual(mine);

    expect((await patch(saveKitchen, { restaurantId: A, settings: parseKitchenSettings(null) })).status).toBe(200);
    c = await stored(A);
    expect(c!.branding.tagline).toBe('Fresh daily');
    expect(c!.kitchen).toEqual(parseKitchenSettings(null));

    as(b.restaurant.ownerUserId!); // a design save with no kitchen settings adds none
    h.active = undefined;
    expect((await patch(saveDesign, { config: {} })).status).toBe(200);
    expect(await stored(B)).not.toHaveProperty('kitchen');
  });

  it('a kitchen login cannot change them but its ticket and screen use them', async () => {
    const a = await makeAccount();
    const cook = await prisma.user.create({ data: { email: `cook-${uid()}@example.test`, role: 'KITCHEN' } });
    await prisma.restaurantUser.create({ data: { userId: cook.id, restaurantId: a.restaurant.id, role: 'KITCHEN' } });
    as(cook.id, 'KITCHEN');
    expect((await patch(saveKitchen, { restaurantId: a.restaurant.id, settings: mine })).status).toBe(403);
    as(a.restaurant.ownerUserId!);
    await patch(saveKitchen, { restaurantId: a.restaurant.id, settings: mine });

    const order = await prisma.order.create({
      data: {
        code: `ORD-${uid()}`, branchId: a.branch.id, customerId: a.customer.id, status: 'RECEIVED', subtotal: 10, total: 10, paymentMethod: 'COD',
        items: { create: { name: 'Dosa', quantity: 1, unitPrice: 10 } },
      },
    });
    as(cook.id, 'KITCHEN');
    const kot = () => kotGET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id: order.id }) });
    const html = await (await kot()).text();
    expect(html).toContain('Counter 2');
    expect(html).toContain('Copy 2 of 2');
    const snapshot = await (await snapshotGET()).json();
    expect(snapshot.settings).toEqual({ [a.branch.id]: mine });

    await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
    expect(await (await kot()).text()).toContain('>CANCELLED<');
    await prisma.order.update({ where: { id: order.id }, data: { status: 'PAYMENT_PENDING' } });
    expect((await kot()).status).toBe(409);
  });
});
