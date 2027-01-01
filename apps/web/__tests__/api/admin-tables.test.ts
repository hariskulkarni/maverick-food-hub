/** Tables: a real, unique name; messages: a limit that is said, not silently applied. */
import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  restaurantTable: { findFirst: vi.fn(), create: vi.fn(async ({ data }: any) => data), update: vi.fn(async ({ data }: any) => data) },
  branch: { findFirstOrThrow: async () => ({ id: 'b1' }) },
}));
vi.mock('@/server/db', () => ({ prisma: db }));
vi.mock('@/server/api-auth', () => ({ requireRestaurantAdminApi: async () => ({ user: { id: 'u1' } }) }));
vi.mock('@/server/tenancy', () => ({ requireRestaurant: async () => ({ id: 'r1' }) }));
import { POST } from '@/app/api/admin/tables/route';
import { PATCH } from '@/app/api/admin/tables/[id]/route';
import { messageTooLong } from '@/server/rider-messaging';

const req = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as any;
const patch = (body: unknown) => PATCH(req(body), { params: Promise.resolve({ id: 't1' }) });
beforeEach(() => { vi.clearAllMocks(); db.restaurantTable.findFirst.mockResolvedValue(null); });

it('refuses a name of spaces and a name that is taken, and trims', async () => {
  expect((await POST(req({ name: '   ', capacity: 2 }))).status).toBe(400);
  expect(await (await POST(req({ name: ' Table 1 ', capacity: 2 }))).json()).toMatchObject({ name: 'Table 1' });
  db.restaurantTable.findFirst.mockResolvedValue({ id: 't2' });
  expect((await POST(req({ name: 'table 1', capacity: 2 }))).status).toBe(409);
  expect(db.restaurantTable.create).toHaveBeenCalledTimes(1);
});

it('an edit checks the name only when it changes', async () => {
  db.restaurantTable.findFirst.mockResolvedValue({ id: 't1', name: 'Table 1' });
  expect((await patch({ name: 'Table 1', capacity: 4 })).status).toBe(200);
  expect((await patch({ name: 'Table 2' })).status).toBe(409);
  expect((await patch({ name: ' ' })).status).toBe(400);
});

it('a message over 4000 characters is refused', () => {
  expect(messageTooLong('x'.repeat(4000))).toBeNull();
  expect(messageTooLong('x'.repeat(4001))!.status).toBe(400);
});
