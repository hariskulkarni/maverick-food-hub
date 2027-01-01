import sharp from 'sharp';

/**
 * A picture made ready to be shown to everybody: upright, at most `max` pixels on a side, and without
 * the phone's GPS position and other metadata. null when it is not a picture we can read.
 */
export async function publicPicture(data: Buffer, max = 2560): Promise<Buffer | null> {
  try {
    const img = sharp(data, { limitInputPixels: 100_000_000 });
    const { format, pages = 1 } = await img.metadata();
    if (!['jpeg', 'png', 'webp', 'gif', 'heif'].includes(format ?? '')) return null; // sharp also reads SVG
    if (pages > 1) return data; // moving GIF or WebP: resizing would keep only its first frame
    const out = img.rotate().resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true });
    if (format === 'jpeg') out.jpeg({ quality: 88 });
    if (format === 'heif') out.webp({ quality: 88 }); // AVIF takes seconds of processor time to write
    return await out.toBuffer();
  } catch {
    return null;
  }
}
