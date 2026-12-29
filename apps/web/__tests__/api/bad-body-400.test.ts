import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { it, expect } from 'vitest';

/** Bad input must be a 400: a thrown parse error becomes a 500 and counts towards the server-error alert. */
it('no route parses a request body outside a try or parseJsonBody', () => {
  const files = execSync(`grep -rlE "\\.parse\\(await req\\.json\\(\\)\\)" src/app/api`, { encoding: 'utf8' }).trim().split('\n');
  const bare = files.filter((f) => /^\s*const .*\.parse\(await req\.json\(\)\)/m.test(readFileSync(f, 'utf8')));
  expect(bare).toEqual([]);
});
