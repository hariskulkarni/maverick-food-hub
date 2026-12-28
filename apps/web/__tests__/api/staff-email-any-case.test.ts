/** Creating staff refuses an email that already exists in another letter case. */
import { describe, it, expect, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/server/db', () => ({
  prisma: {
    $queryRaw: async () => [{ id: 'old' }],
    $transaction: create,
    restaurant: { findUnique: async () => ({ id: 'A' }) },
    user: { findUnique: async ({ where }: any) => (where.id === 'old' ? { id: 'old', email: 'Person@Example.com' } : null), create },
  },
}));
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'su', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/api-auth', () => ({ requireCapabilityApi: async () => ({}), requireSuperAdminApi: async () => ({ user: { id: 'su', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/audit', () => ({ audit: async () => {} }));
vi.mock('argon2', () => ({ default: { hash: async () => 'hash' } }));

import { POST as iamUser } from '@/app/api/platform/iam/users/route';
import { POST as superAdmin } from '@/app/api/platform/iam/super-admins/route';
import { POST as restaurantStaff } from '@/app/api/platform/restaurants/[id]/staff/route';

const req = (role: string) => new Request('http://x', { method: 'POST', body: JSON.stringify({ name: 'Test Person', email: 'person@example.com', password: 'not-a-real-password', role }) }) as any;

describe('email taken in another letter case', () => {
  it.each([
    ['platform team', () => iamUser(req('QA'))],
    ['super admin', () => superAdmin(req('SUPER_ADMIN'))],
    ['restaurant staff', () => restaurantStaff(req('KITCHEN'), { params: Promise.resolve({ id: 'A' }) })],
  ])('%s: 409, nothing created', async (_n, call) => {
    const r = await call();
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: 'email_taken' });
    expect(create).not.toHaveBeenCalled();
  });
});
