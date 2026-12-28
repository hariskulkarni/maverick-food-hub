// Tests scripts/ensure-vapid.cjs on fake .env files. Needs apps/web/node_modules. Run: node <this file>
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const script = path.join(__dirname, '../ensure-vapid.cjs');
const modules = path.join(__dirname, '../../apps/web/node_modules');

function run(env, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vapid-'));
  fs.symlinkSync(modules, path.join(dir, 'node_modules'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, env, { mode: 0o640 });
  fs.chmodSync(file, 0o640);
  for (const [name, body] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), body);
  const go = () => spawnSync('node', [script, dir], { encoding: 'utf8' });
  const r = go();
  const again = go();
  const text = fs.readFileSync(file, 'utf8');
  const backups = fs.readdirSync(dir).filter((f) => f.startsWith('.env.bak-'));
  const modes = ['.env', ...backups].map((f) => fs.statSync(path.join(dir, f)).mode & 0o777);
  const backup = backups[0] && fs.readFileSync(path.join(dir, backups[0]), 'utf8');
  const left = fs.readdirSync(dir).filter((f) => f.includes('.tmp-'));
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout + r.stderr + again.stdout + again.stderr, again: again.status, text, backups, backup, modes, left };
}
const get = (text, k) => new RegExp(`^${k}="(.+)"$`, 'm').exec(text)?.[1];

// No keys (empty lines, no newline at the end): made once, nothing else touched.
const before = 'A=1\n\nVAPID_PUBLIC_KEY=\nB="x y" # note\nVAPID_PRIVATE_KEY="" # none\nNEXTAUTH_URL="https://example.test/"\n#VAPID_SUBJECT=old';
let r = run(before);
assert.equal(r.code, 0, r.out);
assert.equal(r.again, 0);
const [pub, priv] = [get(r.text, 'VAPID_PUBLIC_KEY'), get(r.text, 'VAPID_PRIVATE_KEY')];
assert.equal(Buffer.from(pub, 'base64url').length, 65);
assert.equal(Buffer.from(priv, 'base64url').length, 32);
assert.equal(r.text, `A=1\n\nB="x y" # note\nNEXTAUTH_URL="https://example.test/"\n#VAPID_SUBJECT=old\nVAPID_PUBLIC_KEY="${pub}"\nVAPID_PRIVATE_KEY="${priv}"\nVAPID_SUBJECT="https://example.test"\n`);
assert.ok(!r.out.includes(priv) && !r.out.includes(pub), 'no key is printed');
assert.deepEqual([r.backups.length, r.backup, r.left.length], [1, before, 0]);
assert.ok(r.modes.every((m) => m === 0o640), 'permissions kept');

// Both there: not touched.
const both = "VAPID_PUBLIC_KEY=p\nexport VAPID_PRIVATE_KEY='q'\nVAPID_SUBJECT=https://example.test\n";
r = run(both);
assert.deepEqual([r.code, r.text, r.backups.length], [0, both, 0]);
r = run('A=1\n', { '.env.local': both });
assert.deepEqual([r.code, r.text], [0, 'A=1\n']);

// Only one: loud failure, no change, value not shown.
for (const one of ['VAPID_PUBLIC_KEY=hidden\n', 'VAPID_PRIVATE_KEY=hidden\n']) {
  r = run(one);
  assert.deepEqual([r.code, r.text, r.backups.length], [1, one, 0]);
  assert.match(r.out, /only VAPID_/);
  assert.ok(!r.out.includes('hidden'));
}

// A site address without https cannot be the contact.
r = run('NEXTAUTH_URL=http://example.test\n');
assert.deepEqual([r.code, r.backups.length], [1, 0]);
console.log('ensure-vapid: all passed');
