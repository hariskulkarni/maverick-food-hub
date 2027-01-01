/** Real Postgres: a reader in Telugu never changes what is saved. The wallet give-back finds its own row by the English note. */
import 'next/dist/server/node-environment-baseline'; // as Next starts: gives its request store
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { afterAll, expect, it } from 'vitest';
import '@/i18n/server';
import { t } from '@/i18n/t';
import { prisma } from '@/server/db';
import { WALLET_RESTORE_NOTE, giveBackWalletAndPoints, walletRestoredForOrder } from '@/server/order-benefits';
import { uid } from './fixtures';

/** What Next keeps for a request that carries the Telugu cookie. */
const inTelugu = <T>(fn: () => Promise<T>) =>
  workUnitAsyncStorage.run({ type: 'request', url: { pathname: '/orders' }, cookies: new Map([['flavrly_lang', { value: 'te' }]]) } as never, fn);

afterAll(() => {
  globalThis.__flavrlyI18n = undefined;
  return prisma.$disconnect();
});

it('saves the English wallet note and refuses a second give-back', async () => {
  const id = uid();
  const customer = await prisma.user.create({ data: { role: 'CUSTOMER', email: `te-${id}@test.invalid` } });
  const r = await prisma.restaurant.create({ data: { slug: `te-${id}`, name: `TE ${id}`, status: 'ACTIVE', ownerUserId: customer.id } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `teb-${id}`, line1: 'x', city: 'y', postalCode: '560001' } });
  const order = await prisma.order.create({
    data: { code: `TE-${id}`, branchId: b.id, customerId: customer.id, status: 'CANCELLED', fulfillmentType: 'PICKUP', paymentMethod: 'COD', subtotal: 100, total: 0, walletApplied: 100 } as never,
  });

  await inTelugu(async () => {
    expect(t('Save')).toMatch(/[\u0c00-\u0c7f]/); // the request really is in Telugu
    expect((await prisma.$transaction((tx) => giveBackWalletAndPoints(tx, order.id))).walletRestored).toBe(100);
    expect(await walletRestoredForOrder(prisma, order.id)).toBe(true);
    expect((await prisma.$transaction((tx) => giveBackWalletAndPoints(tx, order.id))).walletRestored).toBe(0);
  });

  const rows = await prisma.walletTransaction.findMany({ where: { orderId: order.id } });
  expect(rows.map((x) => x.note)).toEqual([`${WALLET_RESTORE_NOTE}: order cancelled`]);
  expect(Number((await prisma.wallet.findUniqueOrThrow({ where: { userId: customer.id } })).balance)).toBe(100);
});
