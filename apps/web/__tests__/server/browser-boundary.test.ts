/** What reaches a browser, a spreadsheet or the public uploads folder: rows, links, files, headers. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const h = vi.hoisted(() => ({ queries: [] as { model: string; args: any }[] }));
vi.mock('@/server/db', () => {
  const model = (name: string) => new Proxy({}, {
    get: (_t, op: string) => async (args: any) => {
      if (op === 'findMany') h.queries.push({ model: name, args });
      if (op === 'findMany' || op === 'groupBy') return [];
      if (op === 'count') return 0;
      return op === 'aggregate' ? { _sum: {}, _count: 0, _avg: {} } : null;
    },
  });
  return { prisma: new Proxy({}, { get: (_t, name: string) => model(name) }) };
});
vi.mock('@/server/auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'SUPER_ADMIN' } }) }));
vi.mock('@/server/training/service', () => ({ requiredGapsForUsers: async () => new Map() }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import RidersPage from '@/app/platform/riders/page';
import OrdersPage from '@/app/platform/orders/page';
import LiveOpsPage from '@/app/platform/live-ops/page';
import CodPage from '@/app/platform/cod/page';
import RestaurantsPage from '@/app/platform/restaurants/page';
import { POST as uploadPhoto } from '@/app/api/uploads/route';
import { storage, sniffExt } from '@/server/storage';
import { cmsUrl } from '@/lib/safe-media-url';
import { parseStorefrontConfig } from '@/server/storefront-cms';
import { parseDiscoveryConfig } from '@/server/discovery-cms';
// @ts-expect-error plain JS config without types
import nextConfig from '../../next.config.mjs';

/** Relations loaded as a whole row: `user: true`, or `rider: { include }` with no select. */
const PRIVATE_MODELS = ['user', 'rider', 'order', 'branch', 'restaurant', 'customer', 'owner'];
function wholeRows(node: any, at = ''): string[] {
  return Object.entries(node?.select ?? node?.include ?? {}).flatMap(([k, v]: [string, any]) =>
    PRIVATE_MODELS.includes(k) && !v?.select ? [`${at}${k}`] : typeof v === 'object' ? wholeRows(v, `${at}${k}.`) : []);
}
const list = (model: string) => h.queries.find((q) => q.model === model)!.args;

describe('platform lists send only the columns they show', () => {
  beforeEach(() => { h.queries.length = 0; });
  const none = { searchParams: Promise.resolve({}) };

  it('riders: no password hash, authenticator secret or push token', async () => {
    await RidersPage();
    expect(list('riderProfile').select.user.select).toEqual({ id: true, name: true, phone: true, createdAt: true, suspendedAt: true, deletedAt: true, isTestAccount: true });
    expect(list('riderProfile').select.expoPushToken).toBeUndefined();
  });
  it('orders and live alerts: no delivery or pickup code', async () => {
    await OrdersPage(none as any);
    await LiveOpsPage();
    for (const order of [list('order'), list('orderEscalation').include.order]) {
      expect(order.select.code).toBe(true);
      expect(order.select.deliveryOtp ?? order.select.pickupCode).toBeUndefined();
      expect(wholeRows(order)).toEqual([]);
    }
  });
  it('cash and restaurants: no whole rider or restaurant row', async () => {
    await CodPage();
    await RestaurantsPage(none as any);
    expect(wholeRows(list('codCollection'))).toEqual([]);
    const { select } = list('restaurant');
    expect(select.name).toBe(true);
    expect(select.pan ?? select.gstin ?? select.bankAccountLast4).toBeUndefined();
  });
});

describe('browser CSV downloads', () => {
  it('go through csvLine, which stops spreadsheet formulas', () => {
    const read = (f: string) => readFileSync(path.join(__dirname, `../../src/${f}.tsx`), 'utf8');
    expect(read('components/export-buttons')).toContain(".map(csvLine).join('\\n')");
    for (const f of ['kyc/kyc-queue-client', 'audit-log/audit-client', 'users/explorer', 'orders/explorer', 'cod/cod-client']) {
      expect(read(`app/platform/${f}`), f).toContain('<ExportButtons ');
      expect(read(`app/platform/${f}`), f).not.toContain('text/csv');
    }
  });
});

describe('CMS links', () => {
  it('drops schemes that can run code, also when hidden with control characters', () => {
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', '\u0001javascript:alert(1)', 'vbscript:x', 'data:text/html,<b>x</b>']) {
      expect(cmsUrl(bad), bad).toBe('');
    }
  });
  it('keeps every kind of link editors use', () => {
    for (const ok of ['', '/r/a', '#menu', '?x=1', '/login?next=a:b', 'https://example.com/a', 'mailto:a@example.com', 'tel:+910000000000', '+91 00000 00000']) {
      expect(cmsUrl(ok), ok).toBe(ok);
    }
    expect(cmsUrl('example.com')).toBe('https://example.com'); // typed without its scheme it would open a page here
  });
  it('is applied when both CMS configs are read', () => {
    const s = parseStorefrontConfig({ announcement: { linkHref: 'javascript:alert(1)' }, social: { website: 'javascript:alert(1)', instagram: 'https://example.com/i' } });
    expect(s.announcement.linkHref).toBe('');
    expect(s.social).toEqual({ instagram: 'https://example.com/i' });
    const d = parseDiscoveryConfig({ footer: { columns: [{ title: 'A', links: [{ label: 'L', href: 'javascript:alert(1)' }] }] } });
    expect(JSON.stringify(d.footer)).not.toContain('"L"'); // a link that goes nowhere is left out
  });
});

describe('public uploads', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'boundary-'));
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
  });
  afterEach(async () => { vi.restoreAllMocks(); await fs.rm(dir, { recursive: true, force: true }); });
  const picture = () => sharp({ create: { width: 8, height: 4, channels: 3, background: 'red' } });
  const box = (type: string, major: string, more = '') => Buffer.concat([Buffer.from([0, 0, 0, 16 + more.length]), Buffer.from(type + major + '\0\0\0\0' + more, 'latin1')]);
  const send = (data: Buffer) => {
    const f = new FormData();
    f.append('file', new File([new Uint8Array(data)], 'photo.png', { type: 'image/png' }));
    return uploadPhoto(new Request('http://x/api/uploads', { method: 'POST', body: f }) as any);
  };

  it('takes the extension from the bytes, never from the name', async () => {
    const put = async (name: string, data: Buffer) => path.extname((await storage().put({ name, type: 'image/png', data }, { folder: 'misc' })).url);
    expect(await put('a.pdf', await picture().png().toBuffer())).toBe('.png');
    expect(await put('a.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('.bin');
    expect(await put('a.mp4', Buffer.from('<html><script>1</script></html>'))).toBe('.bin');
  });
  it('knows every type the upload forms accept', async () => {
    for (const [fmt, ext] of [['jpeg', '.jpg'], ['png', '.png'], ['webp', '.webp'], ['gif', '.gif'], ['avif', '.avif']] as const) {
      expect(sniffExt(await picture().toFormat(fmt).toBuffer()), fmt).toBe(ext);
    }
    expect(sniffExt(box('ftyp', 'isom', 'isomavc1mp41'))).toBe('.mp4');
    expect(sniffExt(box('ftyp', 'qt  '))).toBe('.mov');
    expect(sniffExt(box('ftyp', 'heic', 'mif1heic'))).toBe('');
    expect(sniffExt(Buffer.from('1a45dfa3000000000000000000', 'hex'))).toBe('.webm');
    expect(sniffExt(Buffer.from('%PDF-1.7 0123456789'))).toBe('.pdf');
  });
  it('feedback photos: refuses a non-picture and strips the metadata of a real one', async () => {
    expect((await send(Buffer.from('<html><script>1</script></html>'))).status).toBe(415);
    const withGps = await picture().withExif({ IFD0: { Copyright: 'x' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer();
    expect((await sharp(withGps).metadata()).exif).toBeDefined();
    const r = await send(withGps);
    expect(r.status).toBe(200);
    const { url } = await r.json();
    expect(url).toMatch(/^\/uploads\/feedback\/u1\/[\w-]+\.jpg$/);
    expect((await sharp(await fs.readFile(path.join(dir, 'public', url))).metadata()).exif).toBeUndefined();
  });
});

describe('Content-Security-Policy', () => {
  it('allows the two map services we use, no others, and no Google script host', async () => {
    const all = (await nextConfig.headers()).find((x: any) => x.source === '/(.*)').headers;
    const csp: string = all.find((x: any) => x.key === 'Content-Security-Policy').value;
    const part = (name: string) => csp.split('; ').find((p) => p.startsWith(`${name} `))!;
    expect(part('connect-src')).toContain('https://tiles.openfreemap.org');
    expect(part('img-src')).toContain('https://tile.openstreetmap.org');
    expect(part('worker-src')).toContain('blob:');
    expect(csp).not.toMatch(/cartocdn|arcgisonline|\*\.tile\.openstreetmap/);
    expect(part('script-src')).not.toMatch(/google/);
    for (const host of ['https://checkout.razorpay.com', 'https://verify.msg91.com']) expect(part('script-src')).toContain(host);
    for (const d of ['script-src', 'style-src', 'connect-src', 'frame-src']) expect(part(d)).toContain('https://*.hcaptcha.com'); // MSG91's captcha
    expect(csp).toContain("frame-ancestors 'none'");
  });
});

describe('live map', () => {
  it('escapes names: Leaflet writes tooltip strings with innerHTML', () => {
    const src = readFileSync(path.join(__dirname, '../../src/components/live-rider-fleet-map.tsx'), 'utf8');
    const tips = src.match(/\.bindTooltip\([^,]+/g)!;
    expect(tips).toHaveLength(5);
    for (const t of tips) expect(t).toContain('bindTooltip(escapeHtml(');
  });
});
