/** Platform approval of a public rider application never changes an existing account. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ existing: null as any, legacy: null as any, created: null as any, calls: [] as string[] }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({ user: { id: 'sa1', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({ ok: true }) } }));
vi.mock('@/server/audit', () => ({ audit: vi.fn() }));
vi.mock('@/server/db', () => ({
  prisma: {
    riderApplication: {
      findUnique: async () => ({ id: 'app1', status: 'PENDING', phone: '9800000001', name: 'Test', vehicleType: 'BIKE' }),
      update: async () => { m.calls.push('app.update'); },
    },
    user: {
      findUnique: async () => m.existing,
      findFirst: async () => m.legacy,
      update: async () => { m.calls.push('user.update'); return { id: 'u1' }; },
      create: async ({ data }: any) => { m.calls.push('user.create'); m.created = data; return { id: 'u2' }; },
    },
    riderProfile: { create: async () => { m.calls.push('profile'); } },
  },
}));

import { POST } from '@/app/api/platform/rider-applications/[id]/approve/route';
const post = () => POST({} as any, { params: Promise.resolve({ id: 'app1' }) });
beforeEach(() => { m.existing = null; m.legacy = null; m.calls = []; });

describe('platform rider approval', () => {
  it.each(['SUPER_ADMIN', 'ADMIN', 'KITCHEN', 'CUSTOMER', 'RIDER'])('refuses a %s phone without writing', async (role) => {
    m.existing = { id: 'x', role, name: 'Staff' };
    expect((await post()).status).toBe(409);
    expect(m.calls).toEqual([]);
  });
  it('finds an account stored under an older spelling of the number', async () => {
    m.legacy = { id: 'x', role: 'ADMIN' };
    expect((await post()).status).toBe(409);
    expect(m.calls).toEqual([]);
  });
  it('creates a rider with the standard number when nobody has it', async () => {
    expect((await post()).status).toBe(200);
    expect(m.created).toMatchObject({ phone: '+919800000001', role: 'RIDER' });
    expect(m.calls).toEqual(['user.create', 'profile', 'app.update']);
  });
});
