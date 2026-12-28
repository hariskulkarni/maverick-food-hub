/**
 * Pictures uploaded on the public signup form, before any account exists. They
 * wait in uploads/signup/ and move to uploads/restaurants/<slug>/ when the
 * application is sent, so everything still in the waiting folder is unclaimed:
 * it is deleted after a week and its total size is capped.
 * shortcut: local disk only; with STORAGE_DRIVER=s3 nothing moves or expires,
 * add a bucket lifecycle rule before switching.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

const MAX_AGE_MS = 7 * 86_400_000;
export const SIGNUP_UPLOADS_CAP_BYTES = 1024 ** 3;
const SIGNUP_URL = /^\/uploads\/signup\/([a-z-]+)\/([\w-]+\.(?:jpg|png|webp|gif|avif))$/;

function onDisk(url: string): string {
  const pub = path.resolve(process.cwd(), 'public');
  const file = path.resolve(pub, `.${url}`);
  if (!file.startsWith(path.join(pub, 'uploads') + path.sep)) throw new Error('Upload path outside the uploads folder');
  return file;
}

/** Delete expired unclaimed pictures; returns the bytes still waiting. */
export async function pruneSignupUploads(now = Date.now()): Promise<number> {
  const root = onDisk('/uploads/signup');
  let bytes = 0;
  for (const name of await fs.readdir(root, { recursive: true }).catch(() => [] as string[])) {
    const file = path.join(root, name);
    const st = await fs.stat(file).catch(() => null);
    if (!st?.isFile()) continue;
    if (now - st.mtimeMs > MAX_AGE_MS) await fs.unlink(file).catch(() => {});
    else bytes += st.size;
  }
  return bytes;
}

/**
 * Move the signup pictures among `urls` to the restaurant's own folder. `url`
 * maps an old address to the new one (undefined when the picture is gone);
 * `undo` puts them back so the applicant can send the form again.
 */
export async function claimSignupUploads(urls: (string | undefined)[], slug: string) {
  const moved = new Map<string, string | undefined>();
  for (const from of new Set(urls)) {
    const m = from ? SIGNUP_URL.exec(from) : null;
    if (!from || !m) continue;
    const to = `/uploads/restaurants/${slug}/${m[1]}/${m[2]}`;
    await fs.mkdir(path.dirname(onDisk(to)), { recursive: true });
    moved.set(from, await fs.rename(onDisk(from), onDisk(to)).then(() => to, () => undefined));
  }
  return {
    url: (u: string | undefined) => (u && moved.has(u) ? moved.get(u) : u),
    undo: async () => {
      for (const [from, to] of moved) if (to) await fs.rename(onDisk(to), onDisk(from)).catch(() => {});
    },
  };
}
