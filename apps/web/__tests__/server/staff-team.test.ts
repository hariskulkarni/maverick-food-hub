import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ member: null as any, calls: [] as string[], role: null as any, adminLeft: 0, revoked: [] as string[] }));
vi.mock('@/server/platform-user-admin', () => ({ revokeAllSessions: async (_tx: any, id: string, why: string) => { h.revoked.push(`${id}:${why}`); } }));
vi.mock('@/server/db', () => {
  const tx = {
    restaurantUser: { update: async () => h.calls.push('update'), delete: async () => h.calls.push('delete'), count: async () => h.adminLeft },
    branchUser: { updateMany: async () => h.calls.push('branch.update'), deleteMany: async () => h.calls.push('branch.delete') },
    restaurant: { count: async () => 0 },
    user: { update: async ({ data }: any) => { h.role = data.role; } },
  };
  return { prisma: { restaurantUser: { findUnique: async () => h.member }, $transaction: async (fn: any) => fn(tx) } };
});

import { updateStaffAccess } from '@/server/staff-team';

const member = (role: string) => ({ role, user: { role }, restaurant: { ownerUserId: 'owner', parent: null } });
beforeEach(() => { h.member = member('KITCHEN'); h.calls.length = 0; h.role = null; h.adminLeft = 0; h.revoked.length = 0; });

describe('updateStaffAccess', () => {
  it('refuses strangers, the owner, yourself, and a manager acting on a manager', async () => {
    h.member = null;
    expect(await updateStaffAccess('r', 'owner', 'x', null)).toMatchObject({ status: 404 });
    h.member = member('ADMIN');
    expect(await updateStaffAccess('r', 'boss', 'owner', null)).toMatchObject({ status: 403 });
    expect(await updateStaffAccess('r', 'boss', 'boss', 'KITCHEN')).toMatchObject({ status: 403 });
    expect(await updateStaffAccess('r', 'boss', 'm2', null)).toMatchObject({ status: 403 });
    expect(h.calls).toEqual([]);
  });

  it('removing access deletes the memberships and signs the person out', async () => {
    expect(await updateStaffAccess('r', 'boss', 'cook', null)).toEqual({ ok: true, before: 'KITCHEN' });
    expect(h.calls).toEqual(['delete', 'branch.delete']);
    expect(h.revoked).toEqual(['cook:staff_access_removed']);
  });

  it('the owner can demote a manager; the account role follows', async () => {
    h.member = member('ADMIN');
    expect((await updateStaffAccess('r', 'owner', 'm2', 'KITCHEN')).ok).toBe(true);
    expect(h.role).toBe('KITCHEN');
    expect(h.revoked).toEqual(['m2:staff_role_changed']);
  });
});
