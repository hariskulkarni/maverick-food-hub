/** The staff app's money screens: their own copy of the website's rules, and the app's GET routes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import * as app from '../../../admin-native/lib/money-rules';

const m = vi.hoisted(() => ({ role: null as string | null, load: vi.fn(async (): Promise<unknown> => ({})) }));
vi.mock('@/server/auth', () => ({ auth: async () => (m.role ? { user: { id: 'u1', role: m.role } } : null) }));
vi.mock('@/server/platform-money', () => ({
  loadPayoutRules: m.load, loadRiderPayouts: m.load, loadYoupi: m.load, loadYoupiAccounts: m.load, loadCodCollections: m.load, loadCodTotals: m.load, listMoneyRestaurants: m.load,
}));
vi.mock('@/server/pg/dashboards', () => ({ loadPlatformPgOps: m.load }));
vi.mock('@/server/platform-settings', () => ({ getSettlementTaxes: async () => ({ tcsPct: 1, tdsPct: 1 }) }));
vi.mock('@/server/payments/mode', () => ({ paymentMode: async () => 'live' }));
vi.mock('@/server/razorpay/read', () => ({ razorpayAttention: async () => ({ openDisputes: 1 }) }));
vi.mock('@/server/db', () => ({ prisma: { youpiFeatureRequest: { count: async () => 2 }, pgReconException: { count: async () => 3 } } }));

import { GET as overview } from '@/app/api/app/admin/money/route';
import { GET as rules } from '@/app/api/app/admin/money/rules/route';
import { GET as cod } from '@/app/api/app/admin/money/cod/route';
import { GET as payouts } from '@/app/api/app/admin/money/rider-payouts/route';
import { GET as restaurants } from '@/app/api/app/admin/money/restaurants/route';
import { GET as youpi } from '@/app/api/app/admin/money/youpi/route';
import { GET as accounts } from '@/app/api/app/admin/money/youpi/accounts/route';
import { GET as ops } from '@/app/api/app/admin/money/youpi/ops/route';
import { payoutIsLate } from '@/lib/rider-payout-due';

beforeEach(() => { m.role = 'SUPER_ADMIN'; m.load.mockReset().mockResolvedValue({}); });

describe('app routes for money', () => {
  const all = { overview, rules, cod, payouts, restaurants, youpi, accounts, ops };
  it('refuse everybody whose role has no access, and load nothing', async () => {
    for (const [name, get] of Object.entries(all)) {
      m.role = null;
      expect((await get()).status, name).toBe(401);
      for (const role of ['ADMIN_ASSIST', 'DEVELOPER', 'QA', 'GUEST', 'ADMIN', 'KITCHEN', 'RIDER', 'CUSTOMER']) {
        m.role = role;
        expect((await get()).status, `${name} ${role}`).toBe(403);
      }
    }
    expect(m.load).not.toHaveBeenCalled();
  });
  it('answer a super admin, and are never kept', async () => {
    for (const [name, get] of Object.entries({ rules, payouts, restaurants, youpi, accounts, ops })) {
      const r = await get();
      expect([r.status, r.headers.get('cache-control')], name).toEqual([200, 'no-store']);
    }
  });
  it('overview: counts what waits', async () => {
    m.load.mockResolvedValue({ kpi: { requested: 500, requestedCount: 2, paid: 0, failed: 0 }, rows: [{ late: true }, { late: false }], trips: [{}], pending: 90, collectedToday: 0, mismatches: 1 });
    const r = await overview();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toMatchObject({ payouts: { requested: 500, late: 1, trips: 1 }, cod: { pending: 90, mismatches: 1 }, mode: 'live', razorpay: { openDisputes: 1 }, youpi: { requests: 2, exceptions: 3 } });
  });
  it('cash: only the fields that the page shows', async () => {
    m.load.mockResolvedValue({
      kpi: { pending: 1 }, riders: [],
      collections: [{ id: 'c1', orderId: 'o1', riderId: 'r1', amountToCollect: '250.50', amountCollected: null, status: 'PENDING_COLLECTION', notes: null, createdAt: 'x', collectedAt: null, reconciledAt: null, reconciledBy: 'SECRET', order: { code: 'A1', total: '300' }, rider: { user: { name: 'R', phone: null } } }],
    });
    const r = await cod();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(JSON.parse(text).rows[0]).toMatchObject({ code: 'A1', due: 250.5, collected: null, total: 300, rider: 'R' });
  });
});

describe('amounts', () => {
  it('reads rupees exactly', () => {
    expect(['250.00', '₹1,234.5', '0.29', '0', '-1', '1.234', '1e3', ''].map(app.rupeesToPaise)).toEqual([25000, 123450, 29, null, null, null, null, null]);
    expect([25000, 5, 123456].map(app.paiseToRupees)).toEqual(['250.00', '0.05', '1234.56']);
    expect(['1', '10000', '0.99', '10000.01', 'x'].map(app.testPaise)).toEqual([100, 1_000_000, null, null, null]);
    expect(app.rupees(-1234.5)).toBe('-₹1,234.50');
  });
});

describe('the same rules as the website', () => {
  it('cash: a settled record is closed, and waiving sends no amount', () => {
    expect([app.codActions('RECONCILED'), app.codActions('WAIVED')]).toEqual([[], []]);
    expect(app.codActions('PENDING_COLLECTION')).not.toContain('waive');
    expect(app.codActions('MISMATCH')).toContain('waive');
    expect(app.codBody('waive', 250, ' lost ')).toEqual({ notes: 'lost' });
    expect(app.codBody('reconcile', 0, '')).toEqual({ notes: undefined, amount: 0 });
    for (const a of app.codActions('MISMATCH')) expect(existsSync(`src/app/api/platform/cod/[id]/${a}/route.ts`), a).toBe(true);
  });
  it('cash: days are days of India', () => {
    const row = { createdAt: '2026-12-31T19:00:00Z', status: 'COLLECTED', riderId: 'r1' } as app.CodRow; // 1 January, 00:30
    const f = { status: '', riderId: '', from: '', to: '' };
    expect([app.codMatches(row, { ...f, from: '2027-01-01', to: '2027-01-01' }), app.codMatches(row, { ...f, to: '2026-12-31' }), app.codMatches(row, { ...f, status: 'WAIVED' })]).toEqual([true, false, false]);
  });
  it('a file for a spreadsheet never holds a formula', () => {
    expect(['=1+1', '@x', '-5', 'a,"b"', '+91'].map(app.csvCell)).toEqual(["'=1+1", "'@x", '-5', '"a,""b"""', "'+91"]);
  });
  it('a withdrawal needs a UTR and closes when it is paid or failed', () => {
    expect(['412345678901', 'ABCD1234', '41234567890!', 'A'.repeat(23)].map(app.isUtr)).toEqual([true, false, false, false]);
    expect(['REQUESTED', 'PROCESSING', 'PAID', 'FAILED'].map(app.payoutOpen)).toEqual([true, true, false, false]);
    expect(payoutIsLate(new Date('2027-01-01T06:00:00Z'), new Date('2027-01-05T06:00:00Z'))).toBe(false);
  });
  it('payment mode: names the word to type and who is left with cash only', () => {
    const r = (id: string, liveReady: boolean, testReady: boolean) => ({ id, name: id, liveReady, testReady, openLive: 0, openTest: 0 });
    const list = [r('a', true, false), r('b', false, true)];
    expect(app.modeSwitch({ mode: 'live', restaurants: list })).toMatchObject({ next: 'test', word: 'TEST', notReady: [{ id: 'a' }] });
    expect(app.modeSwitch({ mode: 'test', restaurants: list })).toMatchObject({ next: 'live', word: 'LIVE', notReady: [{ id: 'b' }] });
  });
  it('Razorpay: recheck, send again or nothing', () => {
    const row = (status: string, x: Partial<app.RzpRow> = {}) => ({ id: '1', restaurantName: '', status, amountPaise: 1, ...x });
    expect([app.rzpAction('payments', row('FAILED')), app.rzpAction('payments', row('CAPTURED')), app.rzpAction('refunds', row('FAILED', { canRetry: true })), app.rzpAction('refunds', row('PENDING')), app.rzpAction('refunds', row('COMPLETED', { canRetry: true })), app.rzpAction('disputes', row('open'))])
      .toEqual(['recheck', null, 'retry', 'recheck', null, null]);
    expect(app.rzpLook('payments', row('AUTHORIZED', { extra: true }))[0]).toBe('Paid');
    const p = { status: 'PAID', amountPaise: 1000, refundedPaise: 0 } as app.TestPayment;
    expect([app.testRefunds(p), app.testRefunds({ ...p, refundedPaise: 500 }), app.testRefunds({ ...p, refundedPaise: 1000 }), app.testRefunds({ ...p, status: 'OPEN' })]).toEqual([[500, 1000], [500], [], []]);
  });
  it('Flavrly PG: what may be done with an account and an exception', () => {
    expect(app.accountActions({ status: 'REVOKED', disabledForNewAt: null })).toEqual([]);
    expect(app.accountActions({ status: 'VERIFIED', disabledForNewAt: 'x' })).toEqual(['ENABLE_NEW', 'SUSPEND', 'REVOKE']);
    expect(app.pgDecisions('APPROVED')).toEqual(['REJECT', 'DISABLE']);
    const e = (kind: string, x: Partial<app.PgException> = {}) => ({ id: 'e', kind, status: 'OPEN', attemptId: 'a', bankTransactionId: 'b', detail: null, ...x }) as app.PgException;
    expect([app.pgRefundKind(e('LATE_PAYMENT')), app.pgRefundKind(e('RELEASE_HELD')), app.pgRefundKind(e('RELEASE_HELD', { status: 'ACKNOWLEDGED' })), app.pgRefundKind(e('RELEASE_HELD', { status: 'ACKNOWLEDGED', detail: { reason: 'late_payment_accepted' } })), app.pgRefundKind(e('OVERCOLLECTION', { attemptId: null }))])
      .toEqual(['LATE_PAYMENT', null, 'ORDER', 'LATE_PAYMENT', null]);
    expect([app.pgCanAllocate(e('LATE_PAYMENT')), app.pgCanAllocate(e('UNMATCHED')), app.pgCanVoid(e('STALE_PENDING')), app.pgCanAcceptLate(e('LATE_PAYMENT', { bankTransactionId: null }))]).toEqual([false, true, true, false]);
    expect(app.pgRefundKey('e1', 'ORDER', 25000)).toBe('ops-e1-ORDER-25000');
  });
});

describe('pay rules', () => {
  it('times and names', () => {
    expect(['7:30', '19.30', '24:00', '24:01', '12:60', ''].map(app.timeToMinutes)).toEqual([450, 1170, 1440, null, null, null]);
    expect(app.nextVersionName('Rain v3', ['Rain v4', 'Default v9'])).toBe('Rain v5');
  });
  it('shows a field for every number that is saved', () => {
    expect(app.RULE_SECTIONS.flatMap((s) => s.fields.map((f) => f.key)).sort()).toEqual(Object.keys(app.RULE_DEFAULTS).sort());
  });
});
