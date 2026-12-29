/**
 * C12 — admin order routes must be tenant-scoped. Access follows the ORDER's
 * restaurant and the caller's role there (SUPER_ADMIN spans all tenants).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let session: any;
let access: Map<string, any>;
const orders: Record<string, string> = { oA: 'A', oB: 'B', oC: 'C' }; // order -> restaurant

vi.mock('@/server/auth', () => ({ auth: async () => session }));
vi.mock('@/server/tenancy', () => ({ accessibleSet: async () => access }));
vi.mock('@/server/db', () => ({
  prisma: { order: { findUnique: async ({ where }: any) => (orders[where.id] ? { id: where.id, branch: { restaurantId: orders[where.id] } } : null) } },
}));

import { requireOwnedOrder, requireOwnedOrderForAdmin } from '@/app/api/admin/orders/_helpers';

const grant = (id: string, role: string, status = 'ACTIVE') => [id, { restaurant: { id, status }, role }] as const;

beforeEach(() => {
  session = { user: { id: 'u1', role: 'ADMIN' } };
  // Runs A, only cooks at B, nothing at C.
  access = new Map([grant('A', 'ADMIN'), grant('B', 'KITCHEN')]);
});

describe('C12: order admin tenant scope', () => {
  it('reaches orders of every restaurant the account manages, with its role there', async () => {
    expect(await requireOwnedOrder('oA')).toMatchObject({ scopeRestaurantId: 'A', role: 'ADMIN' });
    expect(await requireOwnedOrder('oB')).toMatchObject({ scopeRestaurantId: 'B', role: 'KITCHEN' });
  });

  it("404s for another restaurant's order, an unknown order and an account with no restaurant", async () => {
    expect(((await requireOwnedOrder('oC')) as any).error.status).toBe(404);
    expect(((await requireOwnedOrder('nope')) as any).error.status).toBe(404);
    access = new Map();
    expect(((await requireOwnedOrder('oA')) as any).error.status).toBe(404);
  });

  it('SUPER_ADMIN spans all tenants', async () => {
    session = { user: { id: 'su', role: 'SUPER_ADMIN' } };
    expect(await requireOwnedOrder('oC')).toMatchObject({ scopeRestaurantId: null, role: 'SUPER_ADMIN' });
  });

  it('signed out and customers are refused', async () => {
    session = null;
    expect(((await requireOwnedOrder('oA')) as any).error.status).toBe(401);
    session = { user: { id: 'c', role: 'CUSTOMER' } };
    expect(((await requireOwnedOrder('oA')) as any).error.status).toBe(403);
  });

  it('admin-only actions need the ADMIN role in that restaurant, and an approved restaurant', async () => {
    expect(await requireOwnedOrderForAdmin('oA')).toMatchObject({ restaurantId: 'A' });
    expect(((await requireOwnedOrderForAdmin('oB')) as any).error.status).toBe(403);
    expect(((await requireOwnedOrderForAdmin('oC')) as any).error.status).toBe(404);
    access = new Map([grant('A', 'ADMIN', 'PENDING')]);
    expect(((await requireOwnedOrderForAdmin('oA')) as any).error.status).toBe(403);
  });
});
