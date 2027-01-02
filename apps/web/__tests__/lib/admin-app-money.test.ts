/** The staff app's payment and report rules, compared with the website's own. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as web from '@/components/razorpay/shared';
import { toPaise as webToPaise } from '@/components/razorpay/test-mode';
import type { RzpSetupStatus } from '@/lib/razorpay-types';
import * as app from '../../../admin-native/lib/money';
import { addDays, addMonths, dayKey, inSpan, lastDays, monthGrid, PLATFORM_REPORTS, rangeProblem, reportPath, RESTAURANT_REPORTS } from '../../../admin-native/lib/reports';

const base: RzpSetupStatus = {
  connection: 'DISCONNECTED', owner: null, inherited: false, activeGateway: null, site: 'live', mode: null, keyIdMasked: null, webhookUrl: 'https://x.test/api/hook/parent',
  webhookSecretSet: false, webhookEvents: [], lastWebhookAt: null, lastError: null, acceptingPayments: false, blockers: [], openPayments: 0,
};
const cases: Partial<RzpSetupStatus>[] = [
  {}, { connection: 'FAILED', blockers: [{ code: 'KEYS_FAILED', message: '' }] }, { connection: 'CONNECTED', mode: 'live' },
  { connection: 'CONNECTED', mode: 'test', webhookSecretSet: true }, { connection: 'CONNECTED', mode: 'test', site: 'demo', webhookSecretSet: true, acceptingPayments: true },
  { connection: 'CONNECTED', inherited: true, owner: { id: 'p', name: 'Parent' }, mode: 'live', blockers: [{ code: 'WEBHOOK_SECRET_MISSING', message: '' }] },
  { connection: 'CONNECTED', mode: 'live', blockers: [{ code: 'PHONEPE_ACTIVE', message: '' }, { code: 'WEBHOOK_SECRET_MISSING', message: '' }] },
  { connection: 'CONNECTED', mode: 'live', site: 'demo', blockers: [{ code: 'LIVE_KEYS_IN_DEMO', message: '' }] },
];

describe('Razorpay setup', () => {
  it.each(cases.map((c, i) => [i, c] as const))('case %i reads as on the website', (_i, c) => {
    const s = { ...base, ...c };
    expect(app.stepStates(s)).toEqual(web.stepStates(s));
    expect(app.readiness(s)).toEqual(web.readiness(s));
    expect(app.firstOpenStep(s)).toBe(web.firstOpenStep(s));
    expect(app.ownWebhookUrl(s, 'me')).toBe(web.ownWebhookUrl(s, 'me'));
  });
  it('is ready only when everything is', () => {
    const s = { ...base, connection: 'CONNECTED' as const, mode: 'live' as const, webhookSecretSet: true, lastWebhookAt: '2027-01-01T10:00:00Z', acceptingPayments: true };
    expect(app.stepStates(s)).toEqual(web.stepStates(s));
    expect(app.stepStates(s).ready).toBe('done');
  });
  it('takes the same test amounts', () => {
    for (const v of ['', '0', '0.99', '1', '10.5', '10.555', '10000', '10000.01', '-5', '1e3', ' 20 ']) expect(app.toPaise(v)).toBe(webToPaise(v));
  });
});

describe('Razorpay lists', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  it('counts the time left for a dispute as the website does', () => {
    for (const h of [-1, 0.5, 1, 1.5, 47, 48, 71, 73]) {
      const at = new Date(now + h * 3_600_000).toISOString();
      const [a, w] = [app.deadline(at, now), web.deadline(at, now)];
      expect([a.left, a.urgent]).toEqual([w.left, w.urgent]);
    }
  });
  it('an extra payment was collected, and must go back until all of it is refunded', () => {
    const r = { id: '1', status: 'AUTHORIZED', amountPaise: 1000, extra: true, refundedPaise: 400 };
    expect(app.look('payments', r)[0]).toBe('Paid');
    expect(app.mustGoBack(r)).toBe(true);
    expect(app.mustGoBack({ ...r, refundedPaise: 1000 })).toBe(false);
  });
  it('shows only what needs attention, and a missing amount is never zero', () => {
    const none = { openDisputes: 0, nextDisputeDeadline: null, failedRefunds: 0, extraCaptures: 0, amountMismatches: 0, paidCashToo: 0, deadLetteredEvents: 0 };
    expect(app.attentionItems(none)).toEqual([]);
    expect(app.attentionItems({ ...none, failedRefunds: 2 }).map((i) => [i.n, i.go])).toEqual([[2, ['refunds', 'OWED']]]);
    expect(app.rupees(null)).toBe('—');
    expect(app.rupees(12345678)).toBe('₹1,23,456.78');
  });
});

it('finds the columns of a bank statement under a preamble', () => {
  const columns = app.statementColumns('\uFEFFAccount,1234\nStatement date,2027\nDate,Narration,"Chq./Ref.No.",Value Dt,Withdrawal Amt.,"Deposit, Amt."\n01/01/2027,a,b,c,,5\n');
  expect(columns).toEqual(['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit, Amt.']);
  expect(app.guessColumns(columns)).toEqual({ date: 'Date', valueDate: 'Value Dt', reference: 'Chq./Ref.No.', credit: 'Deposit, Amt.', debit: 'Withdrawal Amt.', narration: 'Narration' });
});

describe('reports', () => {
  it('every report has its route on the server', () => {
    const range = { from: '2027-01-01', to: '2027-01-02' };
    for (const [base, list] of [['/api/admin/reports', RESTAURANT_REPORTS], ['/api/platform/reports', PLATFORM_REPORTS]] as const)
      for (const r of list) for (const type of ['csv', 'xlsx'] as const) {
        const path = reportPath(base, r.slug, range, type);
        expect(existsSync(join(__dirname, '../../src/app', path.split('?')[0], 'route.ts')), path).toBe(true);
      }
  });
  it('days are days in India', () => {
    const late = Date.parse('2026-12-31T18:30:00Z');
    expect(dayKey(late)).toBe('2027-01-01');
    expect(dayKey(late - 1)).toBe('2026-12-31');
    expect(lastDays(7, late)).toEqual({ from: '2026-12-25', to: '2027-01-01' });
    expect(inSpan('2026-12-31T18:29:00Z', 'today', late)).toBe(false);
    expect(inSpan('2026-12-31T18:29:00Z', '7', late)).toBe(true);
  });
  it('allows as many days as the server', () => {
    const to = '2027-06-30';
    expect(rangeProblem({ from: addDays(to, -365), to })).toBeNull();
    expect(rangeProblem({ from: addDays(to, -366), to })).toBe('Choose at most 366 days.');
    expect(rangeProblem({ from: to, to: addDays(to, -1) })).toBe('The start date is after the end date.');
  });
  it('lays out a month from Monday', () => {
    const feb = monthGrid('2028-02');
    expect(feb[0]).toEqual([null, '2028-02-01', '2028-02-02', '2028-02-03', '2028-02-04', '2028-02-05', '2028-02-06']);
    expect(feb.flat().filter(Boolean)).toHaveLength(29);
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
});
