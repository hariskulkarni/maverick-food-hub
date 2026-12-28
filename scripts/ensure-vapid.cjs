/**
 * Runs ON THE VPS, from the deploy and from server-ops.sh. Web push needs a key pair in apps/web/.env.
 * When there is none, makes one and adds it; otherwise changes nothing. Existing keys are never
 * replaced: that would cut off every device that already switched notifications on.
 *
 *   node scripts/ensure-vapid.cjs [apps/web folder]
 *
 * Prints names only, never a key.
 */
const fs = require('node:fs');
const path = require('node:path');

const webDir = path.resolve(process.argv[2] || path.join(__dirname, '../apps/web'));
const line = (key) => new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=(.*)\\n?`, 'gm');
/** The value as dotenv sees it: quotes and a trailing comment removed. */
const value = (raw) => (/^\s*(["'])(.*?)\1/.exec(raw)?.[2] ?? raw.replace(/(^|\s)#.*/, '')).trim();
const read = (text, key) => [...text.matchAll(line(key))].map((m) => value(m[1])).filter(Boolean).pop() || '';

function main() {
  const file = fs.realpathSync(path.join(webDir, '.env'));
  const old = fs.readFileSync(file, 'utf8');
  // Next also reads these two, so a key there counts as present.
  const all = ['.env.production', '.env.local', '.env.production.local']
    .map((f) => path.join(webDir, f)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).concat(old).join('\n');

  const pub = read(all, 'VAPID_PUBLIC_KEY');
  const priv = read(all, 'VAPID_PRIVATE_KEY');
  if (!pub !== !priv) {
    throw new Error(`only ${pub ? 'VAPID_PUBLIC_KEY' : 'VAPID_PRIVATE_KEY'} is set; restore the other one from a backup of .env, or remove both to start again`);
  }
  const add = {};
  if (!pub) {
    const keys = require(require.resolve('web-push', { paths: [webDir] })).generateVAPIDKeys();
    add.VAPID_PUBLIC_KEY = keys.publicKey;
    add.VAPID_PRIVATE_KEY = keys.privateKey;
  }
  if (!read(all, 'VAPID_SUBJECT')) {
    const site = read(all, 'NEXT_PUBLIC_SITE_URL') || read(all, 'NEXTAUTH_URL') || 'https://flavrly.in';
    const url = new URL(site);
    if (url.protocol !== 'https:') throw new Error('the site URL in .env is not https, so VAPID_SUBJECT cannot be set from it');
    add.VAPID_SUBJECT = url.origin;
  }
  const names = Object.keys(add);
  if (!names.length) return console.log('    web push keys: present, nothing changed');

  // Drop empty lines of the names we add, keep everything else byte for byte.
  let text = old;
  for (const k of names) text = text.replace(line(k), '');
  if (text && !text.endsWith('\n')) text += '\n';
  text += names.map((k) => `${k}="${add[k]}"\n`).join('');

  const { mode, uid, gid } = fs.statSync(file);
  const write = (target, body) => {
    const fd = fs.openSync(target, 'wx', 0o600);
    try {
      fs.fchownSync(fd, uid, gid);
      fs.fchmodSync(fd, mode & 0o777);
      fs.writeSync(fd, body);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  };
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  write(`${file}.bak-${stamp}`, old);
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    write(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  console.log(`    web push keys: added ${names.join(', ')} to .env`);
}

try {
  main();
} catch (e) {
  console.error(`ERROR: web push keys: ${e.message}`);
  process.exit(1);
}
