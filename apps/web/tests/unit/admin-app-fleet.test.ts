/** The rider pages of the staff app: their routes keep the gate of the website page, and their rules agree with the website's. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  capability: vi.fn(), superAdmin: vi.fn(), loadShiftsPage: vi.fn(), loadIncidentsPage: vi.fn(), loadDispatchChoices: vi.fn(), loadDeviceRows: vi.fn(),
  docs: vi.fn(),
}));
vi.mock('@/server/api-auth', () => ({ requireCapabilityApi: m.capability, requireSuperAdminApi: m.superAdmin }));
vi.mock('@/server/fleet-pages', () => ({ loadShiftsPage: m.loadShiftsPage, loadIncidentsPage: m.loadIncidentsPage, loadDispatchChoices: m.loadDispatchChoices }));
vi.mock('@/server/rider-insights/devices', () => ({ loadDeviceRows: m.loadDeviceRows }));
vi.mock('@/server/dispatch/insights', () => ({ defaultRange: () => ({ from: '2026-12-26', to: '2027-01-01' }) }));
vi.mock('@/app/api/platform/kyc/route', () => ({ GET: m.docs }));

import { NextRequest } from 'next/server';
import { GET as shifts } from '@/app/api/app/admin/fleet/shifts/route';
import { GET as incidents } from '@/app/api/app/admin/fleet/incidents/route';
import { GET as phones } from '@/app/api/app/admin/fleet/phones/route';
import { GET as dispatch } from '@/app/api/app/admin/fleet/dispatch/route';
import { GET as kycExport } from '@/app/api/app/admin/fleet/kyc-export/route';
import { splitAtGaps as websiteSplit } from '@/lib/rider-replay';
import * as app from '../../../admin-native/lib/fleet';

const forbidden = () => new Response('Forbidden', { status: 403 });
beforeEach(() => {
  vi.clearAllMocks();
  m.capability.mockResolvedValue({ user: { id: 'u' } });
  m.superAdmin.mockResolvedValue({ user: { id: 'u' } });
  m.loadShiftsPage.mockResolvedValue({ shifts: [], counts: { upcoming: 1, completed: 2, missed: 3 } });
  m.loadIncidentsPage.mockResolvedValue({ incidents: [], counts: { open: 1, review: 0, resolved: 4 } });
  m.loadDispatchChoices.mockResolvedValue({ restaurants: [{ id: 'r', name: 'Bowl' }], cities: ['Guntur'] });
  m.loadDeviceRows.mockResolvedValue([{ riderId: 'a' }]);
});

describe('routes', () => {
  it.each([
    ['shifts', shifts, m.loadShiftsPage, { counts: { upcoming: 1, completed: 2, missed: 3 } }],
    ['incidents', incidents, m.loadIncidentsPage, { counts: { open: 1, review: 0, resolved: 4 } }],
    ['phones', phones, m.loadDeviceRows, { rows: [{ riderId: 'a' }] }],
  ] as const)('%s: riders:read, and never stored', async (_name, GET, load, shape) => {
    const ok = await GET();
    expect(m.capability).toHaveBeenCalledWith('riders:read');
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(await ok.json()).toMatchObject(shape);
    load.mockClear();
    m.capability.mockResolvedValue(forbidden());
    expect((await GET()).status).toBe(403);
    expect(load).not.toHaveBeenCalled();
  });
  it('dispatch choices: a super admin only', async () => {
    const ok = await dispatch();
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(await ok.json()).toEqual({ range: { from: '2026-12-26', to: '2027-01-01' }, restaurants: [{ id: 'r', name: 'Bowl' }], cities: ['Guntur'] });
    m.loadDispatchChoices.mockClear();
    m.superAdmin.mockResolvedValue(forbidden());
    expect((await dispatch()).status).toBe(403);
    expect(m.loadDispatchChoices).not.toHaveBeenCalled();
  });
  it('the document list as a file: refused like the list, and without links to the pictures', async () => {
    const req = (format: string) => new NextRequest(`http://x/api/app/admin/fleet/kyc-export?format=${format}`);
    m.docs.mockResolvedValue(Response.json({ documents: [{ submittedAt: '2027-01-01T00:00:00Z', type: 'PAN_CARD', status: 'PENDING', numberMasked: '••••234F', fileUrl: '/api/rider/kyc/1/file?sig=abc', expiresOn: null, reviewedBy: null, reviewedAt: null, rejectionReason: null, rider: { user: { name: '=Ravi', phone: '1' } } }] }));
    const ok = await kycExport(req('csv'));
    const text = await ok.text();
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toContain("'=Ravi");
    expect(text).toContain('••••234F');
    expect(text).not.toContain('sig=');
    m.docs.mockResolvedValue(forbidden());
    expect((await kycExport(req('csv'))).status).toBe(403);
  });
});

describe('rules of the app', () => {
  it('reads and writes a time of India', () => {
    const iso = '2026-12-31T19:30:00.000Z'; // 1 January, 1:00 in India
    expect(app.whenOf(iso)).toEqual({ d: '01/01/2027', m: 60 });
    expect(app.whenIso(app.whenOf(iso))).toBe(iso);
    expect([app.whenIso({ d: ' ', m: 5 }), app.whenIso({ d: '31/02/2027', m: 0 })]).toEqual([null, undefined]);
  });
  it('a document counts until the end of its last day in India', () => {
    const last = '2027-01-01T00:00:00.000Z';
    expect(app.isExpired(last, Date.parse('2027-01-01T18:29:00Z'))).toBe(false);
    expect(app.isExpired(last, Date.parse('2027-01-01T18:31:00Z'))).toBe(true);
    expect(app.isExpired(null)).toBe(false);
  });
  it('refuses numbers outside the limits, empty ones and other writing', () => {
    expect(['', ' ', '1e2', '0x10', '2.5', '0', '11'].map((s) => app.numberProblem(s, 1, 10, true) === null)).toEqual(Array(7).fill(false));
    expect([app.numberProblem('10', 1, 10, true), app.numberProblem('2.5', 1, 10)]).toEqual([null, null]);
  });
  it('splits a way at the silences as the website does, and finds them', () => {
    const points = [0, 10, 20, 400, 410].map((t) => ({ lat: 1, lng: 1, t }));
    const gaps: [number, number][] = [[20, 400]];
    expect(app.splitAtGaps(points, gaps)).toEqual(websiteSplit(points, gaps));
    expect(app.splitAtGaps(points, gaps)).toHaveLength(2);
    expect([app.gapAfter(points, 2, gaps), app.gapAfter(points, 1, gaps), app.gapAfter(points, 4, gaps)]).toEqual([[20, 400], undefined, undefined]);
    expect([app.pointAt(points, 15), app.pointAt(points, 9999)]).toEqual([2, 4]);
  });
  it('sorts the best tier first and leaves the list as it was', () => {
    const r = (id: string, tier: app.Tier, rating: number | null) => ({ id, name: id, phone: null, riderType: 'FLEET', totalDeliveries: 1, rating, totalEarnings: 0, tier });
    const rows = [r('b', 'BRONZE', 5), r('a', 'GOLD', null)];
    expect(app.sortTiers(rows, 'tier').map((x) => x.id)).toEqual(['a', 'b']);
    expect(app.sortTiers(rows, 'rating').map((x) => x.id)).toEqual(['b', 'a']);
    expect(rows[0]!.id).toBe('b');
  });
});

it('asks for the cash of a rider only when the server names the amount', () => {
  const refused = (body: unknown) => app.cashHeld({ status: 409, body });
  expect(refused({ error: 'x', reason: 'cash_open', amount: 250.5 })).toBe(250.5);
  for (const body of [{ reason: 'cash_delivery' }, { reason: 'cash_open' }, 'text', null, undefined]) expect(refused(body)).toBeNull();
  expect(app.cashHeld(new Error('offline'))).toBeNull();
});
