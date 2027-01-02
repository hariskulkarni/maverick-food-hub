import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { Fragment, jsx, jsxs } from '@/i18n/jsx-runtime';
import { t } from '@/i18n/t';
import { Translator } from '@/i18n/translate';
import { problem, readFile } from '../../scripts/i18n';

const te = new Translator({
  Save: 'సేవ్ చేయండి',
  'Pay {0} now': 'ఇప్పుడు {0} చెల్లించండి',
  '{0} item{1}': '{0} {0|ఐటమ్|ఐటమ్స్}',
  'Order {0} is {1}': 'ఆర్డర్ {0}: {1}',
  'It is {0} automatic.': 'ఇది ఆటోమేటిక్ కాదు.',
  'Out for delivery': 'డెలివరీకి బయలుదేరింది',
  '{0} off': '{0} డిస్కౌంట్',
  '{0} {1} found': '{0} {0|డిష్|డిష్‌లు} దొరికాయి',
  'See all': 'అన్నీ చూడండి',
  'Test {0}': '{0} టెస్ట్ చేయండి',
  Water: 'నీళ్లు',
});
const html = (e: ReactElement) => renderToStaticMarkup(e);
const on = () => {
  globalThis.__flavrlyI18n = te;
};
afterEach(() => {
  globalThis.__flavrlyI18n = undefined;
});

describe('JSX in Telugu', () => {
  it('leaves English exactly as React makes it', () => {
    const props = { className: 'x', children: ['Pay ', 5, ' now'] };
    expect(jsxs('p', props).props).toEqual(props);
    expect(html(jsxs('p', props))).toBe('<p class="x">Pay 5 now</p>');
  });

  it('translates text and keeps the spaces and icons around it', () => {
    on();
    expect(html(jsx('b', { children: 'Save' }))).toBe('<b>సేవ్ చేయండి</b>');
    expect(html(jsxs('b', { children: [jsx('i', {}), ' Save'] }))).toBe('<b><i></i> సేవ్ చేయండి</b>');
    expect(html(jsx('b', { children: 'Not known' }))).toBe('<b>Not known</b>');
  });

  it('moves the values of a sentence, elements too', () => {
    on();
    const amount = jsx('b', { children: '₹20' });
    expect(html(jsxs('p', { children: ['Pay ', amount, ' now'] }))).toBe('<p>ఇప్పుడు <b>₹20</b> చెల్లించండి</p>');
    expect(html(jsxs(Fragment, { children: [jsx('i', {}), ' Pay ', 5, ' now'] }))).toBe('<i></i> ఇప్పుడు 5 చెల్లించండి');
    // {' '} is a child of its own.
    expect(html(jsxs('p', { children: ['Pay', ' ', amount, ' ', 'now'] }))).toBe('<p>ఇప్పుడు <b>₹20</b> చెల్లించండి</p>');
    expect(html(jsxs('p', { children: ['It is ', jsx('b', { children: 'not' }), ' automatic.'] }))).toBe('<p>ఇది ఆటోమేటిక్ కాదు.</p>');
  });

  it('finds a sentence however JSX cuts it', () => {
    on();
    expect(html(jsxs('p', { children: [12, ' ', 'dishes', ' found'] }))).toBe('<p>12 డిష్‌లు దొరికాయి</p>');
    expect(html(jsxs('p', { children: ['See', ' ', 'all'] }))).toBe('<p>అన్నీ చూడండి</p>');
    expect(html(jsxs('p', { children: ['Pay ', 'five', ' ', 'now'] }))).toBe('<p>ఇప్పుడు five చెల్లించండి</p>');
    expect(html(jsxs('p', { children: ['Pay ', 5, ' later'] }))).toBe('<p>Pay 5 later</p>');
    expect(html(jsx('p', { children: 'OUT_FOR_DELIVERY' }))).toBe('<p>డెలివరీకి బయలుదేరింది</p>');
  });

  it('never prints an English plural ending after Telugu', () => {
    on();
    expect(html(jsxs('p', { children: [1, ' item', ''] }))).toBe('<p>1 ఐటమ్</p>');
    expect(html(jsxs('p', { children: [3, ' item', 's'] }))).toBe('<p>3 ఐటమ్స్</p>');
    expect(t('3 items')).toBe('3 ఐటమ్స్');
  });

  it('translates a status inside a sentence, not a code or a name', () => {
    on();
    expect(t('Order FL-12 is OUT_FOR_DELIVERY')).toBe('ఆర్డర్ FL-12: డెలివరీకి బయలుదేరింది');
    expect(t('Order FL-12 is out for delivery')).toBe('ఆర్డర్ FL-12: డెలివరీకి బయలుదేరింది');
    expect(t('Order Ravi is late')).toBe('ఆర్డర్ Ravi: late');
    expect(t('20% off')).toBe('20% డిస్కౌంట్');
    expect(t('Weekend 20% off')).toBe('Weekend 20% off');
    expect(t('Order Test Caller is late')).toBe('ఆర్డర్ Test Caller: late');
  });

  it('translates what is shown, never what is sent or compared', () => {
    on();
    const input = jsx('input', { placeholder: 'Save', value: 'Save', name: 'Save', 'aria-label': 'Save', readOnly: true }).props;
    expect(input).toMatchObject({ placeholder: 'సేవ్ చేయండి', 'aria-label': 'సేవ్ చేయండి', value: 'Save', name: 'Save' });
    expect(html(jsx('option', { children: 'Save' }))).toBe('<option value="Save">సేవ్ చేయండి</option>');
    const Tab = () => null;
    expect(jsx(Tab, { title: 'Save', label: 'Save' }).props).toEqual({ title: 'Save', label: 'Save' });
    expect(html(jsx('code', { children: 'Save' }))).toBe('<code>Save</code>');
    expect(html(jsx('h3', { translate: 'no', children: 'Water' }))).toBe('<h3 translate="no">Water</h3>');
  });

  it('gives the same text when an element passes its children on', () => {
    on();
    const Button = ({ children }: { children?: React.ReactNode }) => jsx('button', { children });
    expect(html(jsxs(Button, { children: ['Pay ', 5, ' now'] }))).toBe(html(createElement('button', null, 'ఇప్పుడు ', 5, ' చెల్లించండి')));
  });
});

describe('catalogues', () => {
  const keys = (code: string, server = false) => readFile('x.tsx', code, server).map((x) => x.key);

  it('finds text as the runtime sees it', () => {
    expect(keys(`const a = <p className="flex gap-2"><Icon /> Pay {n} now{' '}<b>x&amp;y</b></p>`)).toContain('Pay {0} now {1}');
    expect(keys(`const a = <b><Icon /> Save</b>`)).toEqual(['Save']);
    expect(keys('Alert.alert("Confirm", `Request ${a} to ${b}? The team pays it; follow it below.`)')).toEqual(['Confirm', 'Request {0} to {1}? The team pays it; follow it below.']);
    expect(keys('const a = <p>{`Turned ${on ? "on" : "off"} today`}</p>')).toEqual(['Turned {0} today', 'on', 'off']);
    expect(keys(`throw new HttpError(400, 'ZONE_UNAVAILABLE: We do not deliver here.')`, true)).toEqual(['We do not deliver here.']);
    expect(keys(`function Box({ title = 'Order notifications', tone = 'x' }: P) { return <b>{title}</b>; }`)).toContain('Order notifications');
    expect(keys(`const a = <option value="PAID_LATE">Paid late</option>`)).toEqual(['Paid late']);
  });

  it('refuses a translation that loses a value', () => {
    const e = { key: 'Pay {0} now', where: 'x | {0} = amount', te: 'చెల్లించండి' };
    expect(problem(e)).toBe('lost slot {0}');
    expect(problem({ ...e, te: '{0} {1}' })).toBe('unknown slot {1}');
    expect(problem({ ...e, te: '{0} చెల్లించండి' })).toBeUndefined();
    expect(problem({ key: '{0} item{1}', where: "x | {0} = n ; {1} = n === 1 ? '' : 's'", te: '{0} {0|ఐటమ్|ఐటమ్స్}' })).toBeUndefined();
    expect(problem({ key: 'It is {0} so.', where: 'x | {0} = <strong> "not" })', te: 'కాదు' })).toBeUndefined();
    expect(problem({ key: 'It is {0} so.', where: 'x | {0} = <a> "Terms" })', te: 'కాదు' })).toBe('lost slot {0}');
  });

  it('lets braces stand that the English text shows too', () => {
    const e = { key: '{name} becomes the guest, {dish} the dish.', where: 'x', te: '{dish} చోట ఐటమ్, {name} చోట గెస్ట్.' };
    expect(problem(e)).toBeUndefined();
    expect(problem({ ...e, te: '{nam} చోట గెస్ట్, {dish} చోట ఐటమ్.' })).toBe('broken slot');
    expect(problem({ ...e, te: '{name చోట గెస్ట్, {dish} చోట ఐటమ్.' })).toBe('broken slot');
    expect(problem({ key: 'Pay {0} now', where: 'x', te: '{0} {name}' })).toBe('broken slot');
  });

  // `npx tsx scripts/i18n.ts check` compares with the source too; that takes half a minute.
  it('has no broken translation', () => {
    const files = [...['shared', 'customer', 'staff', 'admin', 'platform', 'rider-web', 'server'].map((a) => `../../src/i18n/te/${a}.json`), ...['rider', 'admin', 'kitchen'].map((a) => `../../../${a}-native/lib/i18n/te.json`)];
    const texts = files.flatMap((f) => Object.entries(JSON.parse(readFileSync(path.join(__dirname, f), 'utf8')) as Record<string, string>));
    expect(texts.length).toBeGreaterThan(10_000);
    expect(texts.filter(([key, te]) => /^(unknown|broken)/.test(problem({ key, where: '', te }) ?? ''))).toEqual([]);
  });
});

describe('boundaries', () => {
  const src = path.join(__dirname, '../../src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));

  it('the server saves, compares, logs and sends English: it never calls the translator', () => {
    const calls = [...files(path.join(src, 'server')), ...files(path.join(src, 'app/api'))].filter((f) =>
      /@\/i18n\/(t|translate|server|browser)'|__flavrlyI18n/.test(readFileSync(f, 'utf8')),
    );
    // A push and a message from Flavrly are read on the phone as sent, so the rider's own language is chosen here.
    expect(calls.map((f) => path.relative(src, f))).toEqual(['server/push/staff-devices.ts', 'server/rider-messaging.ts', 'server/rider-push.ts']);
  });

  it.each(['rider', 'admin', 'kitchen'])('the %s app has the same translator', (app) => {
    const read = (f: string) => readFileSync(path.join(src, f), 'utf8');
    expect(read(`../../${app}-native/lib/i18n/translate.ts`)).toBe(read('i18n/translate.ts'));
  });
});
