/** Real-PostgreSQL proof of the table booking rules: hours, holds, double bookings, limits and status steps. */
import { expect, it } from 'vitest';
import { prisma, uid } from './fixtures';
import { makeRestaurant } from './rider-fixtures';
import { addDaysToKey, istTodayKey } from '@/lib/ist';
import {
  cancelOwnReservation, confirmReservation, createReservation, findAvailableTables,
  markReservationCompleted, markReservationNoShow, markReservationSeated,
} from '@/server/reservations';

const at = (days: number, time: string) => new Date(`${addDaysToKey(istTodayKey(), days)}T${time}:00+05:30`);
const guest = () => prisma.user.create({ data: { role: 'CUSTOMER', name: 'Guest', email: `g-${uid()}@example.test` } });
const status = async (id: string) => (await prisma.reservation.findUniqueOrThrow({ where: { id } })).status;

async function setup(openMin = 660, closeMin = 1380) {
  const { restaurant, branch } = await makeRestaurant();
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { dineInEnabled: true, reservationDurationMin: 90 } });
  await prisma.operatingHours.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ branchId: branch.id, dayOfWeek, openMin, closeMin })) });
  const table = await prisma.restaurantTable.create({ data: { branchId: branch.id, name: 'T1', capacity: 4 } });
  const book = async (reservedAt: Date, customerId?: string) =>
    createReservation({ branchId: branch.id, tableId: table.id, customerId: customerId ?? (await guest()).id, partySize: 2, reservedAt });
  const free = (reservedAt: Date) => findAvailableTables({ branchId: branch.id, partySize: 2, reservedAt, durationMin: 90 });
  return { branch, table, book, free };
}
const expireHold = (id: string) => prisma.reservation.update({ where: { id }, data: { createdAt: new Date(Date.now() - 30 * 60_000) } });

it('books only inside opening hours and at most 90 days ahead', async () => {
  const { book } = await setup();
  await expect(book(at(1, '03:00'))).rejects.toThrow('open from');
  await expect(book(at(1, '22:30'))).rejects.toThrow('open from'); // would end after closing
  await expect(book(at(91, '19:00'))).rejects.toThrow('90 days');
  await expect(book(at(90, '19:00'))).resolves.toMatchObject({ durationMin: 90 });
  const allDay = await setup(0, 1439);
  await expect(allDay.book(at(1, '23:30'))).resolves.toBeTruthy(); // open round the clock: midnight is no gap
});

it('gives a table to one of two guests who book at the same moment', async () => {
  const { book } = await setup();
  const both = await Promise.allSettled([book(at(1, '19:00')), book(at(1, '19:30'))]);
  expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
});

it('frees the table when the deposit is not paid, and never confirms two guests for it', async () => {
  const { book, free } = await setup();
  const slow = await book(at(1, '19:00'));
  expect(await free(at(1, '19:00'))).toHaveLength(0);
  await expireHold(slow.id);
  expect(await free(at(1, '19:00'))).toHaveLength(1);
  const second = await book(at(1, '19:00'));
  await confirmReservation(second.id);
  await expect(confirmReservation(slow.id)).rejects.toThrow('Another booking');
  expect(await status(slow.id)).toBe('PENDING');
  await expect(confirmReservation(slow.id, 'pay_1', { paid: true })).rejects.toThrow('return your deposit');
  expect(await prisma.reservation.findUniqueOrThrow({ where: { id: slow.id } })).toMatchObject({ status: 'CANCELLED', depositPaid: true, depositPaymentRef: 'pay_1' });
});

it('confirms a late deposit when the table is still free', async () => {
  const { book } = await setup();
  const r = await book(at(1, '19:00'));
  await expireHold(r.id);
  await expect(confirmReservation(r.id, 'pay_2', { paid: true })).resolves.toMatchObject({ status: 'CONFIRMED', depositPaid: true });
});

it('allows three upcoming bookings for one guest, who can cancel their own', async () => {
  const { book } = await setup();
  const me = (await guest()).id;
  const first = await book(at(1, '12:00'), me);
  await book(at(2, '12:00'), me);
  await book(at(3, '12:00'), me);
  await expect(book(at(4, '12:00'), me)).rejects.toThrow('already have 3');
  await expect(cancelOwnReservation(first.id, me)).rejects.toThrow('no longer'); // still waiting for its deposit
  await confirmReservation(first.id);
  await expect(cancelOwnReservation(first.id, (await guest()).id)).rejects.toThrow('no longer');
  await cancelOwnReservation(first.id, me);
  expect(await status(first.id)).toBe('CANCELLED');
  await expect(book(at(4, '12:00'), me)).resolves.toBeTruthy();
});

it('moves a booking only forward', async () => {
  const { book } = await setup();
  const r = await book(at(1, '19:00'));
  await expect(markReservationCompleted(r.id)).rejects.toThrow('PENDING');
  await confirmReservation(r.id);
  await markReservationSeated(r.id);
  await expect(markReservationNoShow(r.id)).rejects.toThrow('SEATED');
  await markReservationCompleted(r.id);
  await expect(markReservationSeated(r.id)).rejects.toThrow('COMPLETED');
  expect(await status(r.id)).toBe('COMPLETED');
});
