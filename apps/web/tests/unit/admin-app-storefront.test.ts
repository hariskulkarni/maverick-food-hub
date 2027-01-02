/** Storefront and kitchen settings in the staff app: its copy of the website's choices is complete, and its routes are gated. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ gate: null as unknown, categories: vi.fn(async (_: unknown): Promise<unknown[]> => []) }));
vi.mock('@/server/tenancy', () => ({ tenantAdminOrError: vi.fn(async () => m.gate) }));
vi.mock('@/server/db', () => ({ prisma: { category: { findMany: m.categories } } }));
vi.mock('@/server/restaurant-settings', () => ({ PUBLIC_SITE: () => 'https://example.test' }));

import { NextRequest } from 'next/server';
import * as kitchen from '../../../admin-native/lib/kitchen';
import * as page from '../../../admin-native/lib/storefront';
import { GET } from '@/app/api/app/admin/storefront/route';
import { POST as ticket } from '@/app/api/app/admin/storefront/ticket/route';
import * as webKitchen from '@/lib/kitchen-settings';
import * as cms from '@/server/storefront-cms';

const restaurant = { id: 'r1', slug: 'bowl', name: 'Bowl', logoUrl: null, coverImageUrl: null, storefrontConfig: null, panNumber: 'never' };
const sample = (body: unknown) => ticket(new NextRequest('http://x/', { method: 'POST', body: JSON.stringify(body) }));
const fresh = () => JSON.parse(JSON.stringify(cms.defaultStorefrontConfig())) as page.Config;

beforeEach(() => { m.gate = restaurant; m.categories.mockClear(); });

describe('the routes', () => {
  it('refuse whoever the website refuses, before reading anything', async () => {
    m.gate = Response.json({ error: 'no' }, { status: 403 });
    expect((await GET()).status).toBe(403);
    expect((await sample({})).status).toBe(403);
    expect(m.categories).not.toHaveBeenCalled();
  });
  it('give the design of this restaurant only, and nothing else of its record', async () => {
    m.categories.mockResolvedValueOnce([{ id: 'c1', name: 'Mains', sortOrder: 1, isActive: true, _count: { menuItems: 4 } }]);
    const r = await GET();
    const body = await r.json();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(m.categories.mock.calls[0]![0]).toMatchObject({ where: { branch: { restaurantId: 'r1' } } });
    expect(Object.keys(body).sort()).toEqual(['categories', 'choices', 'config', 'coverImageUrl', 'kitchen', 'logoUrl', 'name', 'restaurantId', 'slug', 'url']);
    expect(body.categories).toEqual([{ id: 'c1', name: 'Mains', sortOrder: 1, isActive: true, itemCount: 4 }]);
    expect([body.url, body.choices.width.length, body.choices.height.length]).toEqual(['https://example.test/r/bowl', cms.HERO_WIDTHS.length, cms.HERO_HEIGHTS.length]);
  });
  it('draw a sample ticket from the settings on the screen, without the print command', async () => {
    const r = await sample({ ticket: { header: '<b>Hello</b>' } });
    const { html } = await r.json();
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(html).toContain('Chicken Biryani');
    expect(html).not.toContain('<b>Hello</b>');
    expect((await sample(null)).status).toBe(200);
  });
});

describe('the page design in the app', () => {
  it('knows every part type, and what it makes survives the server’s reading', () => {
    expect(Object.keys(page.BLOCKS).sort()).toEqual([...cms.BLOCK_TYPES].sort());
    const c = fresh();
    c.blocks = [...Array.from({ length: page.MAX_BLOCKS }, () => ({ ...page.newBlock('richtext'), body: 'Hello' }))];
    c.hero.slides = Array.from({ length: page.MAX_SLIDES }, (_, i) => ({ src: `https://example.test/${i}.jpg` }));
    expect(page.designProblem(c)).toBeNull();
    const read = cms.parseStorefrontConfig(c);
    expect([read.blocks.length, read.hero.slides.length]).toEqual([page.MAX_BLOCKS, page.MAX_SLIDES]);
    expect(read.blocks[0]!.id).toBe(c.blocks[0]!.id);
  });
  it('refuses what the server would change without a word', () => {
    expect(page.designProblem(fresh())).toBeNull();
    for (const spoil of [(c: page.Config) => { c.branding.accentColor = '#12'; }, (c: page.Config) => { c.infoBar.etaRangeMax = 500; }, (c: page.Config) => { c.topSellers.limit = NaN; }, (c: page.Config) => { c.hero.autoplayMs = 99_000; }]) {
      const c = fresh(); spoil(c);
      expect(page.designProblem(c)).not.toBeNull();
      expect(cms.parseStorefrontConfig(c)).not.toEqual(c);
    }
  });
  it('sends only the groups that changed, and names parts without a picture', () => {
    const from = fresh(), to = fresh();
    to.footer.text = 'New';
    expect(Object.keys(page.changedGroups(from, to))).toEqual(['footer']);
    to.blocks = [page.newBlock('image')];
    to.hero.slides = [{ src: '' }];
    expect(page.incomplete(to)).toEqual(['Slide 1', 'Part 1']);
  });
});

describe('the kitchen settings in the app', () => {
  it('have the website’s choices and limits', () => {
    for (const k of ['TONES', 'REPEATS', 'SCREEN_TEXT_SIZES', 'THEMES', 'COLUMN_CHOICES', 'PAPERS', 'TICKET_TEXT_SIZES', 'MODIFIER_STYLES', 'ITEM_ORDERS', 'COPIES', 'LINE_MAX', 'MINUTES_MAX', 'VOLUME_MIN'] as const) expect(kitchen[k]).toEqual(webKitchen[k]);
    expect(Object.keys(kitchen.SHOWN).sort()).toEqual(Object.keys(webKitchen.kitchenSettingsOf(null).ticket.show).sort());
  });
  it('refuse the same times', () => {
    for (const [yellowMin, redMin] of [[10, 20], [20, 20], [30, 20], [0, 20], [10, 181]]) {
      const s = webKitchen.kitchenSettingsOf(null); const mine = { ...s, screen: { ...s.screen, yellowMin: yellowMin!, redMin: redMin! } };
      expect(kitchen.kitchenProblem(mine)).toBe(webKitchen.kitchenSettingsProblem(mine));
    }
  });
  it('make a real sound file', () => {
    const wav = kitchen.wavOf('beep');
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF');
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(wav.length - 44);
    expect(wav.slice(44).some((b) => b !== 0)).toBe(true);
  });
});
