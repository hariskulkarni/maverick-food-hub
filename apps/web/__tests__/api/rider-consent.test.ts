/** Identity papers are refused until the current notice is accepted; PAN works instead of Aadhaar. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ profile: null as any, updates: [] as any[], audits: [] as string[], approved: true }));
vi.mock('@/lib/rider-consent', async (orig) => ({ ...(await orig<object>()), get RIDER_AGREEMENT_APPROVED() { return m.approved; } }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'RIDER' } }), readRiderBearer: async () => ({ kind: 'valid' }) }));
vi.mock('@/server/audit', () => ({ audit: async (a: string) => { m.audits.push(a); } }));
vi.mock('@/server/storage', () => ({ storage: () => { throw new Error('must not store'); } }));
vi.mock('@/server/db', () => ({
  prisma: {
    riderHeartbeat: { findUnique: async () => null },
    riderPreferences: { findFirst: async () => ({ preferredLanguage: 'te' }) },
    riderProfile: {
      findUnique: async () => m.profile,
      update: async ({ data }: any) => { m.updates.push(data); return { id: 'r1' }; },
    },
  },
}));

import { GET as readConsent, POST as consent } from '@/app/api/rider/consent/route';
import { GET as me } from '@/app/api/rider/me/route';
import { POST as uploadKyc } from '@/app/api/rider/kyc/route';
import { evaluateKycGate } from '@/server/rider-kyc-gate';
import { RIDER_AGREEMENT, RIDER_CONSENT } from '@/lib/rider-consent';
import { RIDER_INSIGHTS_RETENTION_DAYS } from '@/server/rider-insights/retention';

const post = (body: unknown) => consent({ json: async () => body, headers: new Headers() } as any);
beforeEach(() => { m.approved = true; m.updates = []; m.audits = []; m.profile = { id: 'r1', userId: 'u1', kycConsentVersion: null, user: { name: 'T' } }; });

describe('rider consent', () => {
  it('stores version and time for the current notice only', async () => {
    expect((await post({ kind: 'kyc', version: 'old' })).status).toBe(409);
    expect((await post({ kind: 'other', version: 'x' })).status).toBe(400);
    expect(m.updates).toEqual([]);
    expect((await post({ kind: 'location', version: RIDER_CONSENT.location.version })).status).toBe(200);
    expect(m.updates).toEqual([{ locationConsentVersion: RIDER_CONSENT.location.version, locationConsentAt: expect.any(Date) }]);
    expect(m.audits).toEqual(['rider.consent']);
  });
  it('takes the older location notice of app 1.2.1, and the agreement', async () => {
    expect((await post({ kind: 'location', version: '2026-12-29' })).status).toBe(200);
    expect((await post({ kind: 'agreement', version: '2026-12-29' })).status).toBe(409);
    expect((await post({ kind: 'agreement', version: RIDER_AGREEMENT.version })).status).toBe(200);
    expect(m.updates.at(-1)).toEqual({ agreementVersion: RIDER_AGREEMENT.version, agreementAt: expect.any(Date), agreementLanguage: 'te' });
    m.profile.agreementVersion = RIDER_AGREEMENT.version;
    expect((await (await readConsent()).json()).agreement).toMatchObject({ version: RIDER_AGREEMENT.version, accepted: true });
  });
  it('asks nobody to accept a draft: the app hears of no agreement and none can be stored', async () => {
    const meBody = async () => (await me()).json();
    expect((await meBody()).agreement).toEqual({ version: RIDER_AGREEMENT.version, accepted: false });
    m.approved = false;
    expect(await meBody()).not.toHaveProperty('agreement');
    expect(await (await readConsent()).json()).toEqual({ agreement: null });
    expect((await post({ kind: 'agreement', version: RIDER_AGREEMENT.version })).status).toBe(409);
    expect((await post({ kind: 'location', version: RIDER_CONSENT.location.version })).status).toBe(200);
    expect(m.updates).toHaveLength(1);
  });
  it('the agreement says the same in both languages, and the real number of days', () => {
    const { en, te } = RIDER_AGREEMENT.text;
    expect(te.sections.map((s) => s.points.length)).toEqual(en.sections.map((s) => s.points.length));
    const d = RIDER_INSIGHTS_RETENTION_DAYS;
    expect([d.breadcrumbs, d.statusEvents, d.spoofEvents, d.deviceSamples, d.deviceSnapshot]).toEqual([90, 90, 90, 30, 90]);
    for (const t of [en, te]) {
      const [trail, device] = t.sections[4]!.points;
      expect(trail!.match(/\d+/g)).toEqual(['90']);
      expect(device!.match(/\d+/g)).toEqual(['30', '90']);
    }
  });
  it('refuses a document upload without it', async () => {
    const r = await uploadKyc({ headers: new Headers(), formData: async () => new FormData() } as any);
    expect(r.status).toBe(428);
    // Old app builds print a plain-text answer of up to 300 characters as it is, and JSON raw.
    const text = await r.text();
    expect(text).toContain('flavrly.in/rider/kyc');
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text).not.toMatch(/^[<{]/);
    m.profile.kycConsentVersion = RIDER_CONSENT.kyc.version;
    const next = await uploadKyc({ headers: new Headers(), formData: async () => new FormData() } as any);
    expect(next.status).toBe(400);
  });
});

describe('identity document', () => {
  const ok = (type: string) => ({ type, status: 'APPROVED', expiresOn: null }) as any;
  const rest = ['DRIVING_LICENSE', 'VEHICLE_RC', 'VEHICLE_INSURANCE'].map(ok);
  it('accepts Aadhaar or PAN, and needs one of them', () => {
    expect(evaluateKycGate([...rest, ok('PAN_CARD')], true, 'BIKE').canGoOnline).toBe(true);
    expect(evaluateKycGate([...rest, ok('AADHAAR')], true, 'BIKE').canGoOnline).toBe(true);
    const none = evaluateKycGate(rest, true, 'BIKE');
    expect(none.canGoOnline).toBe(false);
    expect(none.message).toContain('Aadhaar card or PAN card');
  });
});
