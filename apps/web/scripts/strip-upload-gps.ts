/**
 * One-off: remove the GPS position, and every other EXIF, XMP and IPTC detail,
 * from pictures uploaded before /api/uploads started doing it.
 *
 *   cd apps/web && npx tsx scripts/strip-upload-gps.ts            # dry run, changes nothing
 *   cd apps/web && npx tsx scripts/strip-upload-gps.ts --apply    # rewrites the files, back up public/uploads first
 *   npx tsx scripts/strip-upload-gps.ts /some/folder [--apply]    # another folder
 *
 * A picture keeps its name, size and format, and is turned upright because its
 * EXIF rotation goes too. One without these details is not touched, so it can
 * run again. Animated pictures and files it cannot read are listed, not changed.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp, { type FormatEnum } from 'sharp';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a.startsWith('-') && a !== '--apply');
const apply = args.includes('--apply');
const root = path.resolve(args.find((a) => !a.startsWith('-')) ?? path.join('public', 'uploads'));

const LOSSY: Record<string, keyof FormatEnum> = { jpeg: 'jpeg', webp: 'webp', heif: 'avif' };

const open = (data: Buffer) => sharp(data, { limitInputPixels: 100_000_000 });
const hasDetails = (m: sharp.Metadata) => Boolean(m.exif || m.xmp || m.iptc);

async function clean(file: string): Promise<'clean' | 'found' | 'skipped'> {
  const data = await fs.readFile(file);
  const meta = await open(data).metadata();
  if (!hasDetails(meta)) return 'clean';
  if ((meta.pages ?? 1) > 1 || !(meta.format === 'png' || meta.format! in LOSSY)) return 'skipped';
  const upright = open(data).rotate();
  // PNG gets no quality setting: that would cut its colours.
  const out = await (meta.format === 'png' ? upright.png() : upright.toFormat(LOSSY[meta.format!]!, { quality: 90 })).toBuffer();
  if (hasDetails(await open(out).metadata())) return 'skipped';
  if (apply) {
    // Write beside it, then swap, so a crash never leaves half a picture.
    const tmp = `${file}.strip-tmp`;
    await fs.writeFile(tmp, out, { mode: (await fs.stat(file)).mode });
    await fs.rename(tmp, file);
  }
  return 'found';
}

async function main() {
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
  const count = { clean: 0, found: 0, skipped: 0 };
  // isFile() is false for a link, so nothing outside the folder is reached.
  for (const e of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name.startsWith('.')) continue;
    const file = path.join(e.parentPath, e.name);
    const result = await clean(file).catch(() => 'skipped' as const);
    count[result]++;
    if (result !== 'clean') console.log(`${result === 'skipped' ? 'not changed, check by hand' : apply ? 'cleaned' : 'would clean'}: ${path.relative(root, file)}`);
  }
  console.log(`${apply ? 'cleaned' : 'would clean'} ${count.found}, nothing to remove ${count.clean}, not changed ${count.skipped}${apply ? '' : ' (dry run, pass --apply)'}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
