/** P1-14 — KYC gate: required docs approved and in date; a bicycle needs only the identity document. */
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/server/db', () => ({ prisma: {} }));
vi.mock('@/server/platform-settings', () => ({ getRiderKycGate: async () => true }));
import { evaluateKycGate, REQUIRED_KYC_TYPES } from '@/server/rider-kyc-gate';

const now = new Date('2026-10-25T06:00:00Z');
const day = 86400_000;
const approvedAll = (expiresOn: Date | null = new Date(now.getTime() + 100 * day)) =>
  REQUIRED_KYC_TYPES.map((type) => ({ type, status: 'APPROVED' as const, expiresOn }));

describe('evaluateKycGate', () => {
  it('passes when every required doc is approved and in date (PAN optional)', () => {
    expect(evaluateKycGate(approvedAll(), true, 'BIKE', now)).toMatchObject({ canGoOnline: true, blockingTypes: [] });
  });
  it('blocks on missing, pending, rejected or expired docs and names them', () => {
    const docs = approvedAll().filter((d) => d.type !== 'AADHAAR');
    docs[0] = { ...docs[0], status: 'PENDING' as any };
    const r = evaluateKycGate(docs, true, 'BIKE', now);
    expect(r.canGoOnline).toBe(false);
    expect(r.blockingTypes).toEqual(expect.arrayContaining(['AADHAAR', docs[0].type]));
    expect(r.message).toMatch(/Aadhaar card/);
    expect(evaluateKycGate(approvedAll().map((d) => ({ ...d, status: 'EXPIRED' as any })), true, 'BIKE', now).canGoOnline).toBe(false);
  });
  it('counts through the expiry day in India and not one day longer', () => {
    const expiresOn = new Date('2026-10-25T00:00:00Z');
    expect(evaluateKycGate(approvedAll(expiresOn), true, 'BIKE', new Date('2026-10-25T18:29:00Z')).canGoOnline).toBe(true);
    expect(evaluateKycGate(approvedAll(expiresOn), true, 'BIKE', new Date('2026-10-25T18:30:00Z')).canGoOnline).toBe(false);
  });
  it('asks a bicycle only for the identity document, and every other vehicle for all papers', () => {
    const identity = approvedAll().filter((d) => d.type === 'AADHAAR');
    expect(evaluateKycGate(identity, true, 'BICYCLE', now).canGoOnline).toBe(true);
    expect(evaluateKycGate([], true, 'BICYCLE', now).blockingTypes).toEqual(['AADHAAR']);
    for (const v of ['BIKE', 'SCOOTER', 'CAR', 'something else']) expect(evaluateKycGate(identity, true, v, now).blockingTypes).toHaveLength(3);
  });
  it('never blocks when the platform setting is off', () => {
    expect(evaluateKycGate([], false, 'BIKE', now)).toMatchObject({ enforced: false, canGoOnline: true });
  });
});
