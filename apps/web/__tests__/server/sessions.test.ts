/**
 * Unit tests for single-active-session enforcement (server/sessions.ts).
 * The safety-critical property: a token whose sid is no longer the user's
 * current session must be rejected (→ forced logout), as is a missing sid,
 * while a matching sid is accepted, and a DB error is thrown instead of answered.
 *
 * sessions.ts uses prisma.user / prisma.userSession + $transaction, so we mock
 * the prisma singleton (same pattern as the other server tests).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const userFindUnique = vi.fn();
const userUpdate = vi.fn();
const userUpdateMany = vi.fn();
const sessFindMany = vi.fn();
const sessFindUnique = vi.fn();
const sessCreate = vi.fn();
const sessUpdate = vi.fn();
const sessUpdateMany = vi.fn();
const txFn = vi.fn();

vi.mock('@/server/db', () => ({
  prisma: {
    user: {
      findUnique: (...a: unknown[]) => userFindUnique(...a),
      update: (...a: unknown[]) => userUpdate(...a),
      updateMany: (...a: unknown[]) => userUpdateMany(...a),
    },
    userSession: {
      findUnique: (...a: unknown[]) => sessFindUnique(...a),
      findMany: (...a: unknown[]) => sessFindMany(...a),
      create: (...a: unknown[]) => sessCreate(...a),
      update: (...a: unknown[]) => sessUpdate(...a),
      updateMany: (...a: unknown[]) => sessUpdateMany(...a),
    },
    $transaction: (cb: any) => txFn(cb),
  },
}));

import { KITCHEN_SESSION_CAP, startSession, isSessionActive, revokeSession } from '@/server/sessions';

beforeEach(() => {
  userFindUnique.mockReset();
  userUpdate.mockReset();
  userUpdateMany.mockReset();
  sessFindMany.mockReset();
  sessFindUnique.mockReset();
  sessCreate.mockReset();
  sessUpdate.mockReset();
  sessUpdateMany.mockReset();
  txFn.mockReset();
  // Default: run the transaction callback against a tx that proxies to the mocks.
  txFn.mockImplementation((cb: any) =>
    cb({
      $queryRaw: async () => [],
      user: { findUnique: (...a: unknown[]) => userFindUnique(...a), update: (...a: unknown[]) => userUpdate(...a), updateMany: (...a: unknown[]) => userUpdateMany(...a) },
      userSession: {
        findMany: (...a: unknown[]) => sessFindMany(...a),
        create: (...a: unknown[]) => sessCreate(...a),
        update: (...a: unknown[]) => sessUpdate(...a),
        updateMany: (...a: unknown[]) => sessUpdateMany(...a),
      },
    })
  );
});

describe('startSession', () => {
  it('revokes prior sessions, creates a new one, and points the user at it', async () => {
    sessUpdateMany.mockResolvedValue({ count: 2 });
    sessCreate.mockResolvedValue({ id: 'sess-new' });
    userUpdate.mockResolvedValue({});
    const sid = await startSession('user-1', { userAgent: 'UA', ipAddress: '1.2.3.4' });
    expect(sid).toBe('sess-new');
    // prior active sessions revoked as "superseded"
    expect(sessUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null },
        data: expect.objectContaining({ revokedReason: 'superseded' }),
      })
    );
    // user.currentSessionId repointed to the new session
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1' }, data: { currentSessionId: 'sess-new' } })
    );
  });

  it('returns null on DB failure (the caller refuses the login)', async () => {
    txFn.mockRejectedValue(new Error('db down'));
    const sid = await startSession('user-1');
    expect(sid).toBeNull();
  });
});

describe('isSessionActive', () => {
  it('refuses a token without a sid', async () => {
    expect(await isSessionActive('user-1', undefined)).toBe(false);
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it('accepts a sid that matches the user current session', async () => {
    userFindUnique.mockResolvedValue({ currentSessionId: 'sess-A' });
    sessUpdate.mockResolvedValue({});
    expect(await isSessionActive('user-1', 'sess-A')).toBe(true);
  });

  it('rejects a sid that was superseded by a newer login', async () => {
    userFindUnique.mockResolvedValue({ currentSessionId: 'sess-B' });
    expect(await isSessionActive('user-1', 'sess-A')).toBe(false);
  });

  it('rejects when the user no longer exists', async () => {
    userFindUnique.mockResolvedValue(null);
    expect(await isSessionActive('ghost', 'sess-A')).toBe(false);
  });

  it('throws on a DB error, so the caller never mistakes it for an answer', async () => {
    userFindUnique.mockRejectedValue(new Error('timeout'));
    await expect(isSessionActive('user-1', 'sess-A')).rejects.toThrow('timeout');
  });
});

describe('KITCHEN tablets', () => {
  beforeEach(() => userFindUnique.mockResolvedValue({ role: 'KITCHEN', currentSessionId: 'newest' }));

  it('a new login keeps the most recently used tablets and revokes the rest', async () => {
    sessFindMany.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
    sessCreate.mockResolvedValue({ id: 't3' });
    expect(await startSession('k')).toBe('t3');
    expect(sessFindMany.mock.calls[0][0]).toMatchObject({ where: { userId: 'k', revokedAt: null, OR: [{ client: null }, { client: 'kitchen-app' }] }, orderBy: { lastSeenAt: 'desc' }, take: KITCHEN_SESSION_CAP - 1 });
    expect(sessUpdateMany.mock.calls[0][0].where).toEqual({ userId: 'k', revokedAt: null, id: { notIn: ['t1', 't2'] } });
  });
  it('an older tablet stays signed in until its own session is revoked', async () => {
    sessUpdate.mockResolvedValue({});
    sessFindUnique.mockResolvedValue({ userId: 'k', revokedAt: null, client: null });
    expect(await isSessionActive('k', 't1')).toBe(true);
    sessFindUnique.mockResolvedValue({ userId: 'k', revokedAt: new Date(), client: null });
    expect(await isSessionActive('k', 't1')).toBe(false);
    expect(await isSessionActive('k', 'newest')).toBe(false);
    sessFindUnique.mockResolvedValue({ userId: 'other', revokedAt: null, client: null });
    expect(await isSessionActive('k', 't1')).toBe(false);
  });
  it('an account that is no longer KITCHEN is back to one session', async () => {
    userFindUnique.mockResolvedValue({ role: 'ADMIN', currentSessionId: 'newest' });
    sessFindUnique.mockResolvedValue({ userId: 'k', revokedAt: null, client: null });
    expect(await isSessionActive('k', 't1')).toBe(false);
  });
});

describe('revokeSession', () => {
  it('marks the session revoked and clears the user pointer', async () => {
    sessFindUnique.mockResolvedValue({ userId: 'u1', client: null, signedInAt: null });
    sessUpdateMany.mockResolvedValue({ count: 1 });
    userUpdateMany.mockResolvedValue({ count: 1 });
    await revokeSession('sess-A', 'user_terminated');
    expect(sessUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { revokedAt: null, OR: [{ id: 'sess-A' }] },
        data: expect.objectContaining({ revokedReason: 'user_terminated' }),
      })
    );
    expect(userUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { currentSessionId: 'sess-A' }, data: { currentSessionId: null } })
    );
  });
});
