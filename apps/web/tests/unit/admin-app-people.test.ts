/** The staff app's screens for people and the system: their rules agree with the website and its routes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@/server/api-auth', () => ({ requireSuperAdminApi: async () => ({ user: { id: 'u1', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/db', () => ({ prisma: { appRelease: { create: m.create } } }));

import { POST as publish } from '@/app/api/platform/app-releases/route';
import { toneFor } from '@/app/platform/observability/obs-ui';
import { isMuted } from '@/server/observability/alerts';
import { csvLine as websiteLine } from '@/server/reports/csv';
import { csvLine, isEmail, isPaused, personLook, readAmount, readMobile } from '../../../admin-native/components/people/rules';
import {
  auditActions, bytes, connectionTone, diskTone, errorTone, lasted, messageTone, minutes, muteOf, MUTES, NEW_RELEASE, releaseBody, releaseErrors, routeErrorTone, slowTone, stateOf, stuckState, type ReleaseForm,
} from '../../../admin-native/components/system/rules';

beforeEach(() => { m.create.mockReset().mockRejectedValue(new Error('reached the database')); });

describe('people', () => {
  it('writes a CSV line exactly as the website does', () => {
    const cells = ['=SUM(A1)', '+910000000000', '-12.50', '-x', '@x', 'a,b', 'say "hi"', 'two\nlines', '\ttab', null, undefined, -4, 7, ''];
    expect(csvLine(cells)).toBe(websiteLine(cells));
  });
  it('takes only amounts of whole paise, above zero and up to the most', () => {
    expect(['50', '₹1,000.50', ' 99.9 ', '100000'].map((t) => readAmount(t, 100_000))).toEqual([50, 1000.5, 99.9, 100_000]);
    for (const t of ['', '0', '-5', '1.234', '1e3', 'abc', '100000.01', '5 5x']) expect(readAmount(t, 100_000), t).toBeNull();
  });
  it('reads an Indian mobile number, and nothing else', () => {
    expect(['6000000000', '+91 60000 00000', '916000000000'].map(readMobile)).toEqual(Array(3).fill('+916000000000'));
    for (const t of ['', '12345', '5000000000', '60000000001']) expect(readMobile(t), t).toBeNull();
    expect([isEmail('a@b.in'), isEmail('a@b'), isEmail('a b@c.in')]).toEqual([true, false, false]);
  });
  it('tells a paused rider from a suspended one', () => {
    const at = '2027-01-01T00:00:00.000Z';
    expect(isPaused({ role: 'RIDER', suspendedAt: at }, at)).toBe(true);
    expect(isPaused({ role: 'RIDER', suspendedAt: at }, null)).toBe(false);
    expect(isPaused({ role: 'ADMIN', suspendedAt: at }, at)).toBe(false);
    expect([personLook({ role: 'RIDER', suspendedAt: at }, true).label, personLook({ role: 'RIDER', suspendedAt: at }).label, personLook({ role: 'RIDER', suspendedAt: at, deletedAt: at }).label, personLook({ role: 'RIDER' }).label]).toEqual(['Paused', 'Suspended', 'Deleted', 'Active']);
  });
});

describe('app releases', () => {
  const good: ReleaseForm = { ...NEW_RELEASE, source: 'link', versionName: '1.3.0', versionCode: '12', downloadUrl: 'https://files.example.com/app.apk' };
  /** 'taken': the route accepted the body and went on to save it. */
  const send = async (f: ReleaseForm) => {
    try { return (await publish(new NextRequest('http://x/api', { method: 'POST', body: JSON.stringify(releaseBody('admin', f, null)) }))).status; } catch { return m.create.mock.calls.length ? 'taken' : 'broken'; }
  };
  const cases: [string, Partial<ReleaseForm>, boolean][] = [
    ['a good one', {}, true], ['a store link only', { platform: 'IOS', downloadUrl: '', storeUrl: 'https://apps.example.com/x' }, true],
    ['no version name', { versionName: ' ' }, false], ['a space in the name', { versionName: '1 3' }, false], ['code 0', { versionCode: '0' }, false], ['code too high', { versionCode: '2100000001' }, false],
    ['minimum above the code', { minSupported: '13' }, false], ['no link', { downloadUrl: '' }, false], ['http', { downloadUrl: 'http://files.example.com/a' }, false], ['a short SHA-256', { sha256: 'abc' }, false],
  ];
  it.each(cases)('agrees with the route about %s', async (_name, change, ok) => {
    const f = { ...good, ...change };
    expect(Object.keys(releaseErrors(f, false)).length === 0).toBe(ok);
    const answer = await send(f);
    if (ok) { expect(m.create).toHaveBeenCalledOnce(); expect(m.create.mock.calls[0]![0].data).toMatchObject({ app: 'admin', platform: f.platform }); } else { expect(answer).toBe(400); expect(m.create).not.toHaveBeenCalled(); }
  });
  it('needs the file for an upload, and sends its token instead of a link', () => {
    const f = { ...good, source: 'upload' as const };
    expect(releaseErrors(f, false)).toHaveProperty('file');
    expect(releaseErrors(f, true)).toEqual({});
    expect(releaseBody('rider', f, 'token')).toMatchObject({ app: 'rider', uploadToken: 'token', downloadUrl: null, sha256: null });
  });
});

describe('observability', () => {
  it('colours every state as the website does', () => {
    const same = { ok: 'success', warn: 'warning', bad: 'danger', muted: 'neutral', info: 'info' };
    for (const s of ['UP', 'OK', 'SUCCESS', 'HEALTHY', 'SENT', 'RESOLVED', 'DEGRADED', 'WARNING', 'RUNNING', 'NEVER', 'FAILING', 'DOWN', 'CRITICAL', 'FAILED', 'OVERDUE', 'FIRING', 'UNKNOWN', 'UNSCHEDULED', 'down', 'SOMETHING'])
      expect(stateOf(s).tone, s).toBe(same[toneFor(s)]);
  });
  it('warns at the numbers of the website', () => {
    expect([0, 0.019, 0.02, 0.05].map(errorTone)).toEqual(['success', 'success', 'warning', 'danger']);
    expect([0, 0.001, 0.05].map(routeErrorTone)).toEqual(['success', 'warning', 'danger']);
    expect([null, 1499, 1500].map(slowTone)).toEqual(['neutral', 'neutral', 'warning']);
    expect([null, 0.1, 0.2].map((r) => messageTone(r, false))).toEqual(['neutral', 'warning', 'danger']);
    expect(messageTone(0, true)).toBe('warning');
    expect([null, 0.79, 0.8, 0.9].map(connectionTone)).toEqual(['neutral', 'neutral', 'warning', 'danger']);
    expect([null, 16, 15, 7].map(diskTone)).toEqual(['neutral', 'neutral', 'warning', 'danger']);
    expect([0, 1, 3].map(stuckState)).toEqual(['OK', 'WARNING', 'CRITICAL']);
  });
  it('finds the mute that silences an alert, its own one first', () => {
    const until = '2999-01-01T00:00:00.000Z';
    const alert = { rule: 'jobs', ruleKey: 'jobs:backup' };
    for (const keys of [[], ['jobs'], ['jobs:backup'], ['jobs', 'jobs:backup'], ['other']]) {
      const mutes = keys.map((key) => ({ key, until }));
      expect(!!muteOf(alert, mutes)).toBe(isMuted(alert.ruleKey, alert.rule, mutes.map((x) => ({ key: x.key, until: new Date(x.until) }))));
    }
    expect(muteOf(alert, [{ key: 'jobs', until }, { key: 'jobs:backup', until }])?.key).toBe('jobs:backup');
    expect(MUTES.every((x) => x.minutes >= 5 && x.minutes <= 10_080)).toBe(true);
  });
  it('writes sizes, times and the order of audit actions', () => {
    expect([bytes(null), bytes(0), bytes(1536), bytes(200 * 1024 ** 2)]).toEqual(['—', '0 B', '1.5 KB', '200.0 MB']);
    expect([lasted(59), lasted(3900), lasted(90_000)]).toEqual(['0 min', '1 h 5 min', '1 d 1 h']);
    expect([minutes(null), minutes(5), minutes(65), minutes(1500)]).toEqual(['—', '5 min', '1 h 5 min', '1 d 1 h']);
    expect(auditActions(['zz.x', 'order.refund', 'restaurant.approve'])).toEqual(['restaurant.approve', 'order.refund', 'zz.x']);
  });
});
