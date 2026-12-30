/**
 * Resets every account that still uses a password published in this repository's git history.
 * The passwords are read from the history at the places listed in .gitleaksignore; none is written here.
 *
 *   cd /opt/restaurant-manager/apps/web
 *   npx tsx scripts/reset-published-passwords.ts           # preview, changes nothing
 *   npx tsx scripts/reset-published-passwords.ts --apply
 *
 * The details show only at a terminal on the server. Through GitHub, whose logs are public, it says
 * only that it ran; what changed is in the audit log (auth.password.published_reset).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { prisma } from '../src/server/db';
import { resetPublishedPasswords } from '../src/server/published-passwords';

const ROOT = path.resolve(__dirname, '../../..');
// The same two shapes as in .gitleaks.toml.
const SHAPES = [
  /\b[A-Z][a-z]{2,}[@#!$][0-9]{3,8}\b/g,
  /(?:(?:password|passwd|passcode|\bpwd)\w*["'`*]*\s*(?::|=|\|)\s*(?:await\s+)?(?:\w+\.)?(?:hash\w*\()?|\bhash(?:Sync|Password)?\(\s*)["'`]([^"'`\s]{8,64})["'`]/gi,
];

function publishedPasswords() {
  const out = new Set<string>();
  let unread = 0;
  for (const l of readFileSync(path.join(ROOT, '.gitleaksignore'), 'utf8').split('\n')) {
    const m = /^([0-9a-f]{40}):(.+):plain-password[\w-]*:(\d+)$/.exec(l.trim());
    if (!m) continue;
    const git = (...args: string[]) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
    let text = '';
    try {
      // Some are on another branch, which the server's copy does not have yet.
      try { git('cat-file', '-e', m[1]); } catch { git('fetch', '--quiet', 'origin', m[1]); }
      text = git('show', `${m[1]}:${m[2]}`);
    } catch { unread++; continue; }
    const line = text.split('\n')[Number(m[3]) - 1] ?? '';
    for (const re of SHAPES) for (const x of line.matchAll(re)) out.add(x[1] ?? x[0]);
  }
  return { list: [...out], unread };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const { list, unread } = publishedPasswords();
  if (!list.length) throw new Error('Could not read the old passwords from the git history. Nothing was changed.');
  const r = await resetPublishedPasswords(list, apply);
  if (unread) {
    console.error('Some places in the git history could not be read, so an old password may have been missed.');
    process.exitCode = 1;
  }
  if (!process.stdout.isTTY) return console.log(apply ? 'Finished. See the audit log for what changed.' : 'Finished the preview. Run it at a terminal on the server to see the numbers.');
  console.log(`old passwords checked: ${list.length}`);
  console.log(`accounts checked:      ${r.checked}`);
  console.log(`${apply ? 'reset' : 'would be reset'}: ${r.reset.length}`);
  for (const id of r.reset) console.log(`  /platform/users/${id}`);
  if (r.kept.length) console.log(`NOT reset, no other super admin could let you back in: ${r.kept.length}. Change this password yourself, now.`);
}

main()
  .catch((e) => { console.error((e as Error).message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
