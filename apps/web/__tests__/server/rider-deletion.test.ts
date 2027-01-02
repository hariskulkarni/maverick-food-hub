/** Rider account deletion: refused while anything is owed; documents and files go. */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, promises as fs } from 'node:fs';

const m = vi.hoisted(() => ({ active: 0, cash: 0, owed: 0, payouts: 0, undecided: 0, docs: [] as any[], writes: {} as Record<string, any> }));
vi.mock('@/server/db', () => {
  const del = (name: string) => ({ deleteMany: async ({ where }: any) => { m.writes[name] = where; } });
  const none = { findMany: async () => [] }; // what is taken out of them: tests/db/rider-promises.db.test.ts
  const tx = {
    riderKycDocument: { deleteMany: async ({ where }: any) => { m.writes.docs = where.id.in; } },
    riderSupportTicket: none, supportTicket: none, riderIncidentReport: none, sosAlert: none, riderConversationMessage: none, riderPayout: none,
    riderReferral: { updateMany: async () => {} }, riderBirthDate: del('birth'), riderEmergencyContact: del('contacts'), riderPreferences: del('prefs'), riderHeartbeat: del('hb'), riderApplication: del('app'),
    riderProfile: { update: async () => {} },
    bugReport: { findMany: async () => [] },
    user: { update: async ({ data }: any) => { m.writes.user = data; } },
  };
  return {
    prisma: {
      riderProfile: { findUnique: async () => ({ id: 'r1', userId: 'u1', user: { role: 'RIDER', phone: 'fake', deletedAt: null }, kycDocuments: m.docs }) },
      riderPayout: { count: async () => m.payouts },
      riderAssignment: { count: async () => m.undecided },
      $transaction: async (fn: any) => fn(tx),
    },
  };
});
vi.mock('@/server/rider-cod', () => ({ codCashInHand: async () => m.cash }));
vi.mock('@/server/rider-payments', () => ({ computeAvailableBalance: async () => m.owed }));
vi.mock('@/server/rider-eligibility', () => ({ activeAssignmentCount: async () => m.active }));
vi.mock('@/server/platform-user-admin', () => ({ revokeAllSessions: async () => {} }));

import { deleteRiderAccount, removeKycFile } from '@/server/rider-deletion';

const root = mkdtempSync(path.join(os.tmpdir(), 'rider-deletion-test-'));
beforeEach(async () => {
  process.env.PRIVATE_UPLOADS_DIR = root;
  m.active = 0; m.cash = 0; m.owed = 0; m.payouts = 0; m.undecided = 0; m.writes = {};
  m.docs = [{ id: 'd1', fileUrl: 'private:rider-kyc/r1/PAN_CARD/a.jpg' }];
  await fs.mkdir(path.join(root, 'rider-kyc/r1/PAN_CARD'), { recursive: true });
  await fs.writeFile(path.join(root, 'rider-kyc/r1/PAN_CARD/a.jpg'), 'x');
  await fs.writeFile(path.join(root, 'other.txt'), 'x');
});
afterAll(() => fs.rm(root, { recursive: true, force: true }));

describe('rider deletion', () => {
  it('refuses while a delivery is active or cash is held', async () => {
    m.active = 1; m.cash = 250;
    const r = await deleteRiderAccount('r1');
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(m.writes).toEqual({});
  });
  it.each([
    [{ owed: 120.5 }, '₹120.5 of earnings not yet withdrawn'],
    [{ payouts: 1 }, '1 payout not yet completed'],
    [{ undecided: 1 }, '1 failed delivery without a decision on the pay'],
  ])('refuses while the rider is owed money: %o', async (over, why) => {
    Object.assign(m, over);
    expect(await deleteRiderAccount('r1')).toEqual({ ok: false, status: 409, error: `Settle first: ${why}.` });
    expect(m.writes).toEqual({});
  });
  it('removes the file, the document row and contact details', async () => {
    expect(await deleteRiderAccount('r1')).toEqual({ ok: true, filesLeft: 0, openCases: 0 });
    await expect(fs.stat(path.join(root, 'rider-kyc/r1/PAN_CARD/a.jpg'))).rejects.toThrow();
    expect(m.writes.docs).toEqual(['d1']);
    expect(m.writes.user).toMatchObject({ phone: null, email: null });
  });
  it('never deletes outside the KYC folder', async () => {
    expect(await removeKycFile('private:rider-kyc/../other.txt')).toBe(false);
    expect(await removeKycFile('private:other.txt')).toBe(false);
    expect(await fs.readFile(path.join(root, 'other.txt'), 'utf8')).toBe('x');
  });
});
