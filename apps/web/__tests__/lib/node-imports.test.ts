import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// In the production build, `await import('node:stream')` has no named exports: the app download failed only there.
it('loads Node modules with a normal import, never on demand', () => {
  const root = join(__dirname, '../../src');
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(500);
  expect(files.filter((f) => /import\('node:stream/.test(readFileSync(join(root, f), 'utf8')))).toEqual([]);
});
