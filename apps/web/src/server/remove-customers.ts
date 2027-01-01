import { OrderStatus, ReservationStatus, Role, type Prisma } from '@prisma/client';
import { prisma } from './db';
import { ADDRESS_FREE_STATUSES } from './address-guard';
import { eraseCustomer } from './erase-customer';
import { ACCOUNT_DELETED_REASON } from './offers';

/** Finished: nothing left to deliver, pay or refund. */
export const DONE = ADDRESS_FREE_STATUSES.filter((s) => s !== OrderStatus.REFUND_PENDING && s !== OrderStatus.REFUND_INITIATED);

const isCustomer: Prisma.UserWhereInput = {
  role: Role.CUSTOMER,
  OR: [{ suspendedReason: null }, { suspendedReason: { not: ACCOUNT_DELETED_REASON } }],
};
/** Why an account must stay for now. The first reason that fits is reported. */
const reasons = (): [string, Prisma.UserWhereInput][] => [
  ['belongs to a restaurant or rider', { OR: [
    { ownedRestaurants: { some: {} } }, { ownedBrands: { some: {} } }, { restaurantMemberships: { some: {} } },
    { branchMemberships: { some: {} } }, { riderProfile: { isNot: null } },
  ] }],
  ['has an order or refund in progress', { orders: { some: { status: { notIn: DONE } } } }],
  ['has an upcoming table booking', { reservations: { some: { status: { in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED] }, reservedAt: { gt: new Date() } } } }],
];
const hasMoney: [string, Prisma.UserWhereInput] = ['has money in the wallet', { walletAccount: { is: { balance: { gt: 0 } } } }];

const removable = (kept: [string, Prisma.UserWhereInput][]): Prisma.UserWhereInput => ({ AND: [isCustomer], NOT: kept.map(([, w]) => w) });
const keptReasons = (withWallet: boolean) => (withWallet ? reasons() : [...reasons(), hasMoney]);

export async function previewCustomerRemoval(withWallet = false) {
  const kept = keptReasons(withWallet);
  const stay: Record<string, number> = {};
  for (let i = 0; i < kept.length; i++) stay[kept[i][0]] = await prisma.user.count({ where: { AND: [removable(kept.slice(0, i)), kept[i][1]] } });
  const where = removable(kept);
  const [total, remove, withHistory, wallet] = await Promise.all([
    prisma.user.count({ where: isCustomer }),
    prisma.user.count({ where }),
    prisma.user.count({ where: { AND: [where, { OR: [{ orders: { some: {} } }, { reservations: { some: {} } }] }] } }),
    prisma.wallet.aggregate({ _sum: { balance: true }, where: { user: isCustomer } }),
  ]);
  return { total, remove, withHistory, stay, walletTotal: Number(wallet._sum.balance ?? 0) };
}

/**
 * Customers without orders or bookings are deleted; the others lose their personal data and keep the
 * records tax law requires. Each is checked again under a lock, so an order placed meanwhile is safe.
 */
export async function removeCustomers(withWallet = false) {
  const where = removable(keptReasons(withWallet));
  const out = { deleted: 0, erased: 0, left: 0, failed: 0 };
  for (const { id } of await prisma.user.findMany({ where, select: { id: true } })) {
    try {
      out[await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR UPDATE`;
        const u = await tx.user.findFirst({ where: { AND: [{ id }, where] }, select: { _count: { select: { orders: true, reservations: true } } } });
        if (!u) return 'left';
        if (u._count.orders + u._count.reservations > 0) {
          await eraseCustomer(tx, id, { asNew: true });
          return 'erased';
        }
        await tx.user.delete({ where: { id } });
        return 'deleted';
      })]++;
    } catch (e) {
      out.failed++;
      console.error(`could not remove ${id}: ${(e as { code?: string }).code ?? (e as Error).name}`);
    }
  }
  return out;
}
