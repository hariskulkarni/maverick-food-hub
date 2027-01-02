/** Who may ride: a pause keeps pay and support open and nothing else; a security lock keeps nothing open. */
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  process.env.NEXTAUTH_SECRET ??= 'test-only-secret';
  return { token: '' };
});
vi.mock('next/headers', () => ({
  headers: async () => new Headers(h.token ? { authorization: `Bearer ${h.token}` } : {}),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('@/server/auth', () => ({ auth: async () => null }));

import { RIDER_AGREEMENT } from '@/lib/rider-consent';
import { prisma } from '@/server/db';
import { adminSetSuspended } from '@/server/platform-user-admin';
import { confirmRiderAge } from '@/server/rider-birth-date';
import { setRiderVehicle } from '@/server/restaurant-riders';
import { riderKycGate } from '@/server/rider-kyc-gate';
import { signRiderToken } from '@/server/rider-auth';
import { approveAllKyc, makeAssignment, makeOrder, makeRestaurant, makeRider } from './rider-fixtures';

let actor: { id: string; role: 'SUPER_ADMIN' };
let branchId: string;
beforeAll(async () => {
  actor = { id: (await prisma.user.create({ data: { role: 'SUPER_ADMIN', name: 'Super' } })).id, role: 'SUPER_ADMIN' };
  branchId = (await makeRestaurant()).branch.id;
});
beforeEach(() => { h.token = ''; });

async function signedInRider() {
  const rider = await makeRider();
  const session = await prisma.userSession.create({ data: { userId: rider.user.id, client: 'rider-app' } });
  h.token = signRiderToken(rider.user.id, session.id).token;
  return rider;
}
const API = new URL('../../src/app/api/rider', import.meta.url).pathname;
const req = (body?: unknown) =>
  new Request('http://site.test/api', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined) as never;
const call = async (path: string, method: 'GET' | 'POST', body?: unknown): Promise<Response> =>
  (await import(/* @vite-ignore */ `${API}/${path}/route.ts`))[method](req(body), { params: Promise.resolve({ id: 'x', orderId: 'x' }) });

const OPEN: [string, 'GET' | 'POST', unknown?][] = [
  ['me', 'GET'], ['earnings', 'GET'], ['payouts', 'GET'], ['cod', 'GET'], ['messages', 'GET'], ['support', 'GET'],
  ['support', 'POST', { category: 'OTHER', subject: 'My pause', message: 'Please look at my account again' }],
  ['account-deletion', 'GET'],
];
const SHUT: [string, 'GET' | 'POST', unknown?][] = [
  ['online', 'POST', { online: true }], ['pool', 'GET'], ['pool/[orderId]/claim', 'POST', {}], ['assignments', 'GET'],
  ['assignments/[id]/accept', 'POST', {}], ['batch-invitations/[id]/accept', 'POST', {}], ['heartbeat', 'POST', {}], ['location', 'POST', {}],
  ['kyc', 'GET'], ['shifts', 'GET'],
];

it('a paused rider keeps pay, messages, support and deletion, and every work route gives the reason', async () => {
  const { user, profile } = await signedInRider();
  expect(await adminSetSuspended(actor as never, user.id, true, ' ', {}, { pause: true })).toMatchObject({ ok: false, status: 400 });
  expect(await adminSetSuspended(actor as never, user.id, true, 'Papers look changed.', {}, { pause: true })).toMatchObject({ ok: true });

  for (const [path, method, body] of OPEN) expect([path, method, (await call(path, method, body)).status]).toEqual([path, method, expect.toSatisfy((s: number) => s < 300)]);
  for (const [path, method, body] of SHUT) {
    const r = await call(path, method, body);
    expect([path, r.status, await r.json()]).toEqual([path, 403, { error: 'rider_paused', message: expect.stringContaining('Reason: Papers look changed. You can') }]);
  }
  expect((await (await call('me', 'GET')).json()).paused).toMatchObject({ reason: 'Papers look changed.' });
  // The withdrawal is judged on its own rules, not on the pause.
  const pay = await call('payouts', 'POST', { amount: 1 });
  expect(await pay.text()).not.toContain('paused');
  expect(pay.status).not.toBe(403);
  expect((await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id } })).isOnline).toBe(false);
  expect(await prisma.riderConversationMessage.count({ where: { conversation: { riderId: profile.id }, body: { contains: 'Papers look changed' } } })).toBe(1);

  await adminSetSuspended(actor as never, user.id, false, undefined);
  expect((await call('pool', 'GET')).status).toBe(200);
});

it('a security lock, or a suspension written by any other path, opens nothing', async () => {
  for (const lock of [
    (id: string) => adminSetSuspended(actor as never, id, true, 'Stolen phone'),
    (id: string) => prisma.user.update({ where: { id }, data: { suspendedAt: new Date() } }),
    // A lock on top of a pause.
    async (id: string) => {
      await adminSetSuspended(actor as never, id, true, 'x', {}, { pause: true });
      await adminSetSuspended(actor as never, id, true, 'Stolen phone');
    },
  ]) {
    const { user } = await signedInRider();
    await lock(user.id);
    for (const [path, method, body] of [...OPEN, ...SHUT]) expect([path, (await call(path, method, body)).status]).toEqual([path, expect.toSatisfy((s: number) => s === 401 || s === 403)]);
  }
});

it('a bicycle rides on the identity document; a motor vehicle needs its papers again', async () => {
  const { profile } = await makeRider();
  await approveAllKyc(profile.id);
  await setRiderVehicle(profile.id, { branchId, vehicleType: 'SCOOTER' });
  expect((await riderKycGate(profile.id)).canGoOnline).toBe(true);
  await setRiderVehicle(profile.id, { branchId, vehicleType: 'BICYCLE' });
  await prisma.riderKycDocument.deleteMany({ where: { riderId: profile.id, type: 'VEHICLE_RC' } });
  expect((await riderKycGate(profile.id)).canGoOnline).toBe(true);
  await setRiderVehicle(profile.id, { branchId, vehicleType: 'BIKE' });
  expect((await riderKycGate(profile.id)).blockingTypes).toHaveLength(3);
  expect((await prisma.riderProfile.findUniqueOrThrow({ where: { id: profile.id } })).isOnline).toBe(false);
});

it('no approval without a date of birth of 18 years or more; a refused date is not saved', async () => {
  const { profile } = await makeRider();
  expect(await confirmRiderAge(profile.id)).toBe('Enter the date of birth.');
  expect(await confirmRiderAge(profile.id, new Date().toISOString().slice(0, 10))).toMatch(/18/);
  expect(await prisma.riderBirthDate.count({ where: { riderId: profile.id } })).toBe(0);
  expect(await confirmRiderAge(profile.id, '1990-05-01')).toBeNull();
  expect(await confirmRiderAge(profile.id)).toBeNull();
});

it('an old agreement stops going online and new orders, not the delivery in hand; accepting it opens both', async () => {
  const { user, profile } = await signedInRider();
  await approveAllKyc(profile.id);
  await prisma.riderProfile.update({ where: { id: profile.id }, data: { agreementVersion: '2020-01-01' } });
  const { order: inHand } = await makeOrder(branchId, { status: 'READY' });
  const a = await makeAssignment({ orderId: inHand.id, riderId: profile.id, status: 'ACCEPTED' });
  const { order: next } = await makeOrder(branchId);
  const at = async (path: string, params: object, body: unknown) =>
    (await import(/* @vite-ignore */ `${API}/${path}/route.ts`)).POST(req(body), { params: Promise.resolve(params) }) as Promise<Response>;

  const refused = { message: expect.stringContaining('flavrly.in/rider'), code: 'agreement/required' };
  const online = await at('online', {}, { online: true });
  expect([online.status, await online.json()]).toEqual([409, expect.objectContaining(refused)]);
  const claim = await at('pool/[orderId]/claim', { orderId: next.id }, {});
  expect([claim.status, await claim.json()]).toEqual([409, { error: refused.message, code: 'agreement_required' }]);

  expect((await at('assignments/[id]/pickup', { id: a.id }, {})).status).toBe(200);
  expect((await at('assignments/[id]/deliver', { id: a.id }, { otp: '4821', codCollected: 450, amountCollected: 450 })).status).toBe(200);

  expect((await at('consent', {}, { kind: 'agreement', version: RIDER_AGREEMENT.version, language: 'te' })).status).toBe(200);
  expect(await prisma.riderProfile.findUnique({ where: { userId: user.id }, select: { agreementVersion: true, agreementLanguage: true, agreementAt: true } }))
    .toEqual({ agreementVersion: RIDER_AGREEMENT.version, agreementLanguage: 'te', agreementAt: expect.any(Date) });
  expect((await at('online', {}, { online: true })).status).toBe(200);
});
