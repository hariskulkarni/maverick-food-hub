import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** What the type check and the other tests let through, and what would stop a screen or weaken the kitchen app only in its release build. */
const root = join(__dirname, '../../../kitchen-native');
const files = ['app', 'components', 'lib'].flatMap((d) => (readdirSync(join(root, d), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(root, d, f)));
const having = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => f.slice(root.length + 1));

it('puts key before spread props', () => {
  expect(files.length).toBeGreaterThan(40);
  expect(having(/<[A-Z][\w.]*\b[^<>]*?\{\.\.\.[^}]*\}[^<>]*?\bkey=/)).toEqual([]);
});

it('calls no hook that React Compiler cannot see as one', () => {
  expect(having(/\w\.use\(\)/)).toEqual([]);
});

it('leaves the saved login to the alarm module: two copies would end each other', () => {
  expect(having(/\/api\/auth\/saved-login|\/session\/(renew|save)/)).toEqual([]);
});

it('draws the bar with connection, alarm and problems around every screen', () => {
  expect(readFileSync(join(root, 'app/(kitchen)/_layout.tsx'), 'utf8')).toContain('<Frame>');
});

it('asks Android for no more than it needs, and belongs to no Expo project yet', () => {
  const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
  expect(expo.android.permissions).toEqual(['INTERNET', 'ACCESS_NETWORK_STATE', 'VIBRATE'].map((p) => `android.permission.${p}`));
  expect(expo.android.blockedPermissions).toEqual(expect.arrayContaining(['SYSTEM_ALERT_WINDOW', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'].map((p) => `android.permission.${p}`)));
  expect(expo.extra?.eas).toBeUndefined();
});
