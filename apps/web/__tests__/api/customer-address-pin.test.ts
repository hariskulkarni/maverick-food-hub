import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ create: vi.fn(async () => ({ id: 'a1' })), update: vi.fn(async () => ({ id: 'a1' })) }));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/server/address-guard', () => ({ changesLocation: () => false, addressHasActiveOrder: async () => false, ADDRESS_IN_USE_MESSAGE: '' }));
vi.mock('@/server/db', () => {
  const address = { create: h.create, update: h.update, updateMany: vi.fn(), findUnique: async () => ({ id: 'a1', userId: 'u1' }) };
  return { prisma: { address, $transaction: (f: (tx: unknown) => unknown) => f({ address }) } };
});

import { POST } from '@/app/api/customer/addresses/route';
import { PATCH } from '@/app/api/customer/addresses/[id]/route';
import { POST as OLD_POST } from '@/app/api/addresses/route';

const req = (body: object) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as never;
const address = { label: 'Home', line1: '1 Road', city: 'Guntur', postalCode: '522002' };
const patch = (body: object) => PATCH(req(body), { params: Promise.resolve({ id: 'a1' }) });
beforeEach(() => vi.clearAllMocks());

it('an address needs a real PIN code, and the answer says so', async () => {
  for (const res of [await POST(req({ ...address, postalCode: 'abc' })), await OLD_POST(req({ ...address, postalCode: '12' })), await patch({ postalCode: '012345' })]) {
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/6 digits/);
  }
  expect(h.create).not.toHaveBeenCalled();
  expect(h.update).not.toHaveBeenCalled();
});

it('a good PIN is saved, and a change without one passes', async () => {
  expect((await POST(req({ ...address, postalCode: ' 522002 ' }))).status).toBe(200);
  expect(h.create).toHaveBeenCalledWith({ data: expect.objectContaining({ postalCode: '522002' }) });
  expect((await patch({ floor: '3' })).status).toBe(200);
});
