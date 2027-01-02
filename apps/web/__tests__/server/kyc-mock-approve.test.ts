/**
 * C13 — a mock verifier PASS must NOT auto-approve a PAN/DL document; it must
 * be left PENDING for manual review. A real verifier PASS still auto-approves.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let outcome: any = { status: 'PASS', provider: 'mock' };
let updateData: any = null;
let ageProblem: string | null = null;

vi.mock('@/server/kyc-verifiers', () => ({ runLiveVerification: async () => outcome }));
vi.mock('@/server/db', () => ({
  prisma: { riderKycDocument: { update: async ({ data }: any) => { updateData = data; return {}; }, findUniqueOrThrow: async () => ({ riderId: 'r1' }) } }
}));
vi.mock('@/server/rider-birth-date', () => ({ confirmRiderAge: async () => ageProblem }));
vi.mock('@/server/audit', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));

import { liveVerifyAndPersist } from '@/server/kyc';

beforeEach(() => { updateData = null; });

describe('C13: mock PASS does not auto-approve', () => {
  it('mock PASS on a PAN leaves status unset (PENDING, manual review)', async () => {
    outcome = { status: 'PASS', provider: 'mock' };
    await liveVerifyAndPersist('d1', { type: 'PAN_CARD', number: 'ABCDE1234F' } as any);
    expect(updateData.status).toBeUndefined();
  });

  it('real verifier PASS without a confirmed name match goes to manual review', async () => {
    for (const nameMatch of [undefined, false]) {
      outcome = { status: 'PASS', provider: 'karza', nameMatch, details: { name: 'Test Person' } };
      await liveVerifyAndPersist('d1', { type: 'PAN_CARD', number: 'ABCDE1234F' } as any);
      expect(updateData.status).toBeUndefined();
      expect(updateData).not.toHaveProperty('verifierResponse');
    }
  });

  it('real verifier PASS with a matching name on a PAN auto-approves', async () => {
    outcome = { status: 'PASS', provider: 'karza', nameMatch: true };
    await liveVerifyAndPersist('d1', { type: 'PAN_CARD', number: 'ABCDE1234F' } as any);
    expect(updateData.status).toBe('APPROVED');
    ageProblem = 'Enter the date of birth.';
    await liveVerifyAndPersist('d1', { type: 'PAN_CARD', number: 'ABCDE1234F' } as any);
    expect(updateData.status).toBeUndefined();
  });
});
