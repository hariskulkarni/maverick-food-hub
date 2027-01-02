import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** Both mistakes pass the type check and every test, and stop a screen only in the release build of the admin app. */
const root = join(__dirname, '../../../admin-native');
const files = ['app', 'components', 'lib'].flatMap((d) => (readdirSync(join(root, d), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(root, d, f)));
const having = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => f.slice(root.length + 1));

it('puts key before spread props', () => {
  expect(files.length).toBeGreaterThan(200);
  expect(having(/<[A-Z][\w.]*\b[^<>]*?\{\.\.\.[^}]*\}[^<>]*?\bkey=/)).toEqual([]);
});

it('calls no hook that React Compiler cannot see as one', () => {
  expect(having(/\w\.use\(\)/)).toEqual([]);
});
