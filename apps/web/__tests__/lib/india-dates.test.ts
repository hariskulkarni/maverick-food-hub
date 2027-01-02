/**
 * Every date people see is an India date. This reads the source of the web app and the rider app and
 * fails when a date is formatted, or its calendar day or hour is read, without naming a time zone.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { istInputToDate, istInputValue } from '@/lib/ist';
import { fmtDate } from '@/lib/utils';
import { licenseStatus } from '@/server/food-license';
import { applyOrderToProgress } from '@/server/challenges';

const APPS = path.resolve(__dirname, '../../..');
const ROOTS = ['web/src', 'rider-native/app', 'rider-native/components', 'rider-native/lib'];

const DATE_OPTIONS = /\b(dateStyle|timeStyle|weekday|year|month|day|hour|minute|second)\b/;
// shortcut: a bare `x.toLocaleString()` counts as a date only when x is named like one; needs the type checker to do better.
const DATE_NAME = /(^d|dt|date|time|when|now|today|since|until|from|to|start|end|expires?|At|On|By|Date|Time|From|To|Until)!?$/;
// These read the clock of the machine the code runs on.
const LOCAL_CLOCK = new Set([
  'getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getTimezoneOffset', 'toDateString', 'toTimeString',
  'setFullYear', 'setMonth', 'setDate', 'setHours', 'setMinutes'
]);

function problems(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      const on = node.expression.expression.getText(tree);
      const options = node.arguments[1]?.getText(tree) ?? '';
      const isDate = name === 'toLocaleDateString' || name === 'toLocaleTimeString'
        || (name === 'toLocaleString' && (on.includes('new Date(') || DATE_OPTIONS.test(options) || DATE_NAME.test(on)));
      const utcToday = name === 'toISOString' && /^new Date\((Date\.now\(\)[^)]*)?\)$/.test(on)
        && ts.isPropertyAccessExpression(node.parent) && ['slice', 'split', 'substring'].includes(node.parent.name.text);
      if ((isDate && !options.includes('timeZone')) || LOCAL_CLOCK.has(name) || utcToday) report(node);
    }
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.expression.getText(tree) === 'Intl.DateTimeFormat'
      && !node.arguments?.[1]?.getText(tree).includes('timeZone')) report(node);
    ts.forEachChild(node, visit);
  };
  const report = (node: ts.Node) =>
    found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1} ${node.getText(tree).replace(/\s+/g, ' ').slice(0, 100)}`);
  visit(tree);
  return found;
}

describe('no date without a time zone', () => {
  it('the check catches each kind and leaves numbers alone', () => {
    const bad = [
      "new Date(x).toLocaleString('en-IN')", 'when.toLocaleString()', 'order.placedAt.toLocaleString()', "x.toLocaleDateString('en-IN', { day: 'numeric' })",
      'x.toLocaleTimeString()', "x.toLocaleString('en-IN', { hour: 'numeric' })", "new Intl.DateTimeFormat('en-IN').format(x)",
      'new Date().toISOString().slice(0, 10)', 'x.getDate()', 'x.setHours(0, 0, 0, 0)', 'x.getTimezoneOffset()'
    ];
    for (const code of bad) expect(problems('a.ts', code), code).toHaveLength(1);
    const good = [
      "Number(total).toLocaleString('en-IN')", 'count.toLocaleString()', "v.toLocaleString('en-IN', { maximumFractionDigits: 2 })",
      "new Date(x).toLocaleString('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' })", 'x.toISOString()', 'x.getUTCDate()', 'setHours(1)'
    ];
    for (const code of good) expect(problems('a.ts', code), code).toEqual([]);
  });

  it('holds for the whole web app and rider app', () => {
    const files = ROOTS.flatMap((root) =>
      readdirSync(path.join(APPS, root), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${root}/${f}`));
    expect(files.length).toBeGreaterThan(500);
    // Show dates with fmtDate (lib/utils) or formatIst (lib/ist); get "today" and day starts from lib/ist.
    expect(files.flatMap((f) => problems(f, readFileSync(path.join(APPS, f), 'utf8')))).toEqual([]);
  });
});

describe('a machine outside India', () => {
  const zone = process.env.TZ;
  beforeAll(() => { process.env.TZ = 'America/New_York'; });
  afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

  const lateEvening = new Date('2026-12-28T20:00:00Z'); // 01:30 on the 29th in India

  it('shows and edits India time, and saving an unchanged form keeps the instant', () => {
    expect(fmtDate(lateEvening)).toMatch(/^29 Dec 2026, 1:30/);
    expect(istInputValue(lateEvening)).toBe('2026-12-29T01:30');
    expect(istInputToDate(istInputValue(lateEvening))).toEqual(lateEvening);
    expect([istInputValue(null), istInputValue(''), istInputValue('nonsense')]).toEqual(['', '', '']);
  });

  it('counts licence days from the India day', () => {
    expect(licenseStatus('2026-12-29', true, null, lateEvening).daysLeft).toBe(0);
    expect(licenseStatus('2026-12-28', true, null, lateEvening).state).toBe('expired');
  });

  it('counts a weekend order by the India weekend, and keeps a streak saved with the older Saturday key', () => {
    const challenge: any = { type: 'WEEKEND_STREAK', target: 5, window: 'LIFETIME', validFrom: new Date(0), validTo: null, minOrderValue: null };
    const order = (iso: string) => ({ id: iso, customerId: 'c', total: 100, placedAt: new Date(iso) });
    const after = (iso: string, metadata: any = {}, value = 0) =>
      applyOrderToProgress(challenge, { value, metadata, completed: false }, order(iso)).next;
    // Friday 19:00Z is Saturday 00:30 in India; Sunday 19:00Z is already Monday there.
    expect(after('2026-12-25T19:00:00Z')).toMatchObject({ value: 1, metadata: { lastWeekendISO: '2026-12-27' } });
    expect(after('2026-12-27T19:00:00Z').value).toBe(0);
    expect(after('2026-12-27T06:00:00Z', { lastWeekendISO: '2026-12-19' }, 1).value).toBe(2);
  });
});
