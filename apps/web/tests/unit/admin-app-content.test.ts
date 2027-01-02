/** Setup of restaurants, help, training and the restaurants page in the staff app: the same rules as the website, and its two new GET routes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ gate: null as unknown, asked: [] as string[], unassigned: vi.fn(), pickers: vi.fn() }));
vi.mock('@/server/api-auth', () => ({
  requireSuperAdminApi: async () => { m.asked.push('super'); return m.gate; },
  requireCapabilityApi: async (c: string) => { m.asked.push(c); return m.gate; },
}));
vi.mock('@/server/db', () => ({ prisma: { restaurant: { findMany: m.unassigned }, offer: { findMany: m.pickers }, siteContent: { findUnique: async () => null } } }));

import * as setup from '../../../admin-native/lib/setup-rules';
import * as md from '../../../admin-native/lib/content-markdown';
import * as help from '../../../admin-native/lib/content-help';
import * as training from '../../../admin-native/lib/content-training';
import * as page from '../../../admin-native/lib/content-discovery';
import { GET as unassigned } from '@/app/api/app/admin/setup/unassigned/route';
import { GET as discovery } from '@/app/api/app/admin/content/discovery/route';
import { inIndia } from '@/lib/geo/place';
import { parseHelpMarkdown } from '@/lib/help-markdown';
import { validatePinCode } from '@/lib/onboarding/validators';
import { MAX_COMMISSION_PCT } from '@/lib/platform-fees';
import { parseMarkdown } from '@/lib/training-markdown';
import { restaurantAddress, slugifyName } from '@/server/brands';
import { defaultDiscoveryConfig, parseDiscoveryConfig } from '@/server/discovery-cms';
import { fssaiBlocker } from '@/server/food-license';
import { ArticleInput } from '@/server/help/authoring';
import { toIndianMobileE164 } from '@/server/phone';
import { isReservedSlug } from '@/server/restaurant-wizard';
import { ModuleContentSchema } from '@/server/training/authoring';
import { gradeQuiz } from '@/server/training/grading';

beforeEach(() => {
  m.gate = { user: { id: 'u1', role: 'SUPER_ADMIN' } };
  m.asked = [];
  m.unassigned.mockReset().mockResolvedValue([{ id: 'r1', name: 'Spice', slug: 'spice', cuisine: null, contactPhone: 'SECRET', _count: { branches: 2 } }]);
  m.pickers.mockReset().mockResolvedValue([{ id: 'o1', name: 'Lunch', code: null, type: 'FLAT', isActive: false, validFrom: null, validTo: null, restaurantId: null, restaurant: null, internalNote: 'SECRET' }]);
});

describe('new routes', () => {
  it('pass on a refusal and load nothing', async () => {
    for (const status of [401, 403]) {
      m.gate = Response.json({ error: 'no' }, { status });
      for (const call of [unassigned, discovery]) expect((await call()).status).toBe(status);
    }
    expect(m.asked.slice(0, 2)).toEqual(['super', 'cms:read']);
    expect(m.unassigned).not.toHaveBeenCalled();
    expect(m.pickers).not.toHaveBeenCalled();
  });
  it('give what the page shows and no more', async () => {
    const a = await unassigned();
    expect(a.headers.get('cache-control')).toBe('no-store');
    expect(await a.json()).toEqual({ restaurants: [{ id: 'r1', name: 'Spice', slug: 'spice', cuisine: null, branchCount: 2 }] });
    const b = await discovery();
    expect(b.headers.get('cache-control')).toBe('no-store');
    const body = await b.json();
    expect(body.offers).toEqual([{ id: 'o1', name: 'Lunch', code: null, type: 'FLAT', lifecycle: 'paused', scope: 'Platform-wide' }]);
    expect(body.config).toHaveProperty('carousel.slides');
  });
});

describe('a new restaurant', () => {
  const now = new Date('2027-01-01T20:00:00Z'); // already 2 January in India
  const day = (k: string) => setup.dayText(k);
  const draft = (): setup.Draft => {
    const d = setup.newDraft((() => { let n = 0; return () => `k${n++}`; })());
    return {
      ...d, name: 'Café Spice-Route 9', address: setup.webAddress('Café Spice-Route 9'), phone: '98765 43210',
      branch: { ...d.branch, line1: 'Main Road', city: 'Guntur', pin: '522001', lat: 16.3, lng: 80.4 }, licence: { ...setup.EMPTY_LICENCE, number: '10012345678901', until: '31/12/2030' },
      staff: d.staff.map((s, i) => ({ ...s, email: `Person${i}@example.com` })),
    };
  };
  it('has the same address, PIN, phone and place rules as the website', () => {
    for (const n of ['Café Spice-Route 9', '  Wok & Sizzler ', '---', 'ab'.repeat(50)]) {
      expect(setup.webAddress(n)).toBe(restaurantAddress(n));
      expect(setup.brandAddress(n)).toBe(slugifyName(n));
    }
    expect(setup.webAddress('a-b c')).not.toContain('-');
    for (const s of ['www', 'admin', 'platform', 'kitchen', 'rider', 'api', 'spice']) expect(!!setup.addressProblem(s)).toBe(isReservedSlug(s));
    for (const p of ['522001', '022001', '5220', '']) expect(!!setup.pinProblem(p)).toBe(validatePinCode(p) !== null);
    for (const p of ['9876543210', '+91 98765-43210', '09876543210', '12345', '5876543210', '']) expect(setup.mobileOf(p)).toBe(toIndianMobileE164(p));
    for (const [lat, lng] of [[16, 80], [80, 16], [6, 68], [37.6, 80]] as const) expect(setup.inIndia(lat, lng)).toBe(inIndia({ lat, lng }));
    expect(setup.MAX_COMMISSION).toBe(MAX_COMMISSION_PCT);
  });
  it('accepts exactly the licences that the server accepts', () => {
    for (const number of ['10012345678901', '30012345678901', '1001', '', '1001 2345 678901']) for (const until of ['', '2027-01-01', '2027-01-02', '2030-12-31']) for (const checked of ['', '2027-01-02', '2027-01-03']) for (const noEnd of [true, false]) {
      const l = { number, until: day(until), noEnd, checked: day(checked) };
      const b = setup.licenceBody(l);
      expect([l, !!setup.licenceProblem(l, now)]).toEqual([l, fssaiBlocker(b.number, b.expiresOn, b.checkedOn, now) !== null]);
    }
    expect(setup.dayKey('31/02/2027')).toBeNull();
    expect(setup.dayKey('5-1-27')).toBe('2027-01-05');
  });
  it('finds what is missing, and sends nothing incomplete', () => {
    expect(setup.allProblems(draft(), now)).toEqual([]);
    const d = draft();
    expect(setup.stepProblems({ ...d, staff: d.staff.map((s) => ({ ...s, email: 'a@example.com' })) }, 3)).toHaveLength(1);
    expect(setup.stepProblems({ ...d, branch: { ...d.branch, lat: null } }, 2, now)).toHaveLength(1);
    expect(setup.stepProblems({ ...d, commission: '51' }, 0)).toHaveLength(1);
    const body = setup.newRestaurantBody(d, (k) => `pw-${k}`);
    expect(body.identity).toMatchObject({ slug: 'cafspiceroute9', contactPhone: '+919876543210', commissionPct: 15 });
    expect(body.staff[0]).toMatchObject({ role: 'ADMIN', email: 'person0@example.com', tempPassword: 'pw-k0' });
    expect(body.branch.hours).toHaveLength(7);
  });
  it('keeps a draft without any password', () => {
    const text = setup.draftToKeep(draft());
    expect(text.toLowerCase()).not.toContain('password');
    expect(setup.keptDraft(text)).toEqual(draft());
    for (const bad of ['', '{', '{}', '{"v":2,"draft":{}}', 'null']) expect(setup.keptDraft(bad)).toBeNull();
  });
  it('makes first passwords of clear letters only', () => {
    expect(setup.passwordFrom('AbCdEfGhJkMnPqRsTuVw01OlI')).toBe('AbCdEfGhJkMn');
    expect(setup.passwordFrom('0000')).toBeNull();
  });
  it('sends only what was changed', () => expect(setup.changedOnly({ a: 'x', b: 'y', c: '' }, { a: 'x ', b: '', c: 'z' })).toEqual({ b: null, c: 'z' }));
});

describe('long texts', () => {
  const text = '## Start *now*\n### Small\nOne **bold** and *soft* `code`\nline [site](https://x.in) [bad](javascript:x) [art](help:my-page)\n\n- a\n* b\n1. one\n2) two\n> note\n> more\n![pic](/a.webp)\n![far](https://x.in/a.png)\n![no](ftp://x)\n# One\ntext';
  it('help articles are drawn from the same blocks as on the website', () => expect(md.parseHelpMarkdown(text)).toEqual(parseHelpMarkdown(text)));
  it('lessons too', () => {
    const web = parseMarkdown(text).map((b) => b.type === 'heading' ? { type: `h${b.level}`, inline: [{ t: 'text', v: b.text }] } : b.type === 'paragraph' ? { type: 'p', inline: b.spans } : b.type === 'list' ? { type: b.ordered ? 'ol' : 'ul', items: b.items } : { type: 'img', src: b.src, alt: b.alt });
    expect(md.parseLesson(text)).toEqual(web);
  });
  it('the buttons put marks in and take them away', () => {
    const on = md.withMark('say hello now', { start: 4, end: 9 }, 'bold');
    expect(on.text).toBe('say **hello** now');
    expect(md.withMark(on.text, on.at, 'bold')).toEqual({ text: 'say hello now', at: { start: 4, end: 9 } });
    expect(md.withMark('**a**', { start: 2, end: 3 }, 'italic').text).toBe('***a***');
    expect(md.withMark('x\na\nb\ny', { start: 2, end: 5 }, 'ol').text).toBe('x\n1. a\n2. b\ny');
    expect(md.withMark('- a\n- b', { start: 0, end: 7 }, 'ul').text).toBe('a\nb');
    expect(md.withMark('\nrest', { start: 0, end: 0 }, 'h2').text).toBe('## \nrest');
    expect(md.withLink('see it', { start: 4, end: 6 }, 'this', 'help:a').text).toBe('see [this](help:a)');
  });
  it('a complete article passes the server, and keeps its text as it is', () => {
    const d = { ...help.NEW_ARTICLE, title: 'Print a bill', slug: 'print-a-bill', summary: 'How to print', body: '## A\n\n  text  ', tags: 'Bill, , print', relatedSlugs: 'kot' };
    expect(help.articleProblem(d)).toBeNull();
    expect(ArticleInput.parse(help.articleBody(d))).toMatchObject({ tags: ['bill', 'print'], relatedSlugs: ['kot'], appArea: null });
    expect(help.articleBody(d).body).toBe(d.body);
    for (const bad of [{ title: 'a' }, { slug: 'A b' }, { summary: '' }, { body: ' ' }, { audience: [] }, { relatedSlugs: 'A B' }]) expect(help.articleProblem({ ...d, ...bad })).not.toBeNull();
  });
});

describe('training', () => {
  const saved = {
    id: 'm1', slug: null, title: 'Safety', summary: null, category: 'SAFETY', audience: 'RIDER', heroImageUrl: null, durationMin: 10, order: 0, isRequired: true, isActive: true, blocksShift: true, passMarkPct: 80, maxAttempts: null, retakeCooldownMin: 0, dueDays: 7,
    version: 2, versionPublishedAt: '2027-01-01T00:00:00Z', translations: { te: { title: 'TE' }, hi: { title: 'HI' } }, convertedFromLegacy: false,
    lessons: [{ id: 'l1', kind: 'CHECKLIST', title: 'Helmet', body: '## Wear it', mediaUrl: null, checklistItems: ['a', 'b'], translations: { te: { title: 'TL', checklistItems: ['only one'] } } }],
    questions: [{ id: 'q1', prompt: 'Helmet?', options: ['Yes', 'No', 'Maybe'], correctIndex: 1, explanation: null, translations: { te: { prompt: 'TQ' } } }],
  } as training.Module;
  it('saves without a change what came, with every translation', () => {
    const body = JSON.parse(JSON.stringify(training.moduleBody(training.moduleDraft(saved), saved, true, false)));
    expect(ModuleContentSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ title: 'Safety', maxAttempts: null, blocksShift: true, translations: { te: { title: 'TE' }, hi: { title: 'HI' } } });
    expect(body.lessons[0]).toMatchObject({ id: 'l1', body: '## Wear it', checklistItems: ['a', 'b'], translations: { te: { title: 'TL' } } });
    expect(body.questions[0]).toMatchObject({ id: 'q1', correctIndex: 1, translations: { te: { prompt: 'TQ' } } });
  });
  it('keeps the right answer when another one is removed', () => {
    const q = { ...training.newQuestion('k'), options: ['a', 'b', 'c'], correct: 2 };
    expect(training.withoutOption(q, 0)).toMatchObject({ options: ['b', 'c'], correct: 1 });
    expect(training.withoutOption(q, 2)).toMatchObject({ options: ['a', 'b'], correct: 0 });
  });
  it('refuses an incomplete module', () => {
    const d = training.moduleDraft(saved);
    expect(training.moduleProblem(d, true)).toBeNull();
    expect(training.moduleProblem({ ...d, lessons: [] }, true)).not.toBeNull();
    expect(training.moduleProblem({ ...d, lessons: [] }, false)).toBeNull();
    expect(training.moduleProblem({ ...d, pass: '101' }, false)).not.toBeNull();
    expect(training.moduleProblem({ ...d, questions: [{ ...d.questions[0]!, options: ['a', 'a'] }] }, false)).toContain('Question 1');
  });
  it('marks the quiz as the server does, and falls back to English', () => {
    for (const a of [[0, 1, 1], [0, undefined, 1], [1, 0, 0]] as (number | undefined)[][]) {
      const server = gradeQuiz([0, 1, 1].map((correctIndex, i) => ({ id: `${i}`, correctIndex })), Object.fromEntries(a.map((x, i) => [`${i}`, x])), 67);
      expect(training.grade([0, 1, 1], a, 67)).toEqual({ right: server.correctCount, pct: server.scorePct, passed: server.passed });
    }
    expect(training.languagesOf(saved)).toEqual(['en', 'hi', 'te']);
    expect(training.asLearner(saved, 'te').lessons[0]).toMatchObject({ title: 'TL', body: '## Wear it', items: ['a', 'b'] });
  });
});

describe('the restaurants page', () => {
  const base = defaultDiscoveryConfig();
  it('sends a whole config that the server keeps', () => {
    expect(page.configProblem(base)).toBeNull();
    const slide = { ...page.NEW_SLIDE, src: '/uploads/banners/a.webp', headline: 'Hello' };
    const tile = { ...page.NEW_TILE, label: 'Chicken 65' };
    const next = { ...base, carousel: { ...base.carousel, slides: [slide] }, whatsOnYourMind: { ...base.whatsOnYourMind, tiles: [tile] } };
    const kept = parseDiscoveryConfig(next);
    expect(kept.carousel.slides[0]).toEqual(slide);
    expect(kept.whatsOnYourMind.tiles[0]).toMatchObject({ label: 'Chicken 65', slug: page.tileSlug(tile) });
    expect(page.changedSections(base, next).map((s) => s.id)).toEqual(['carousel', 'whatsOnYourMind']);
  });
  it('offers only choices that the server knows', () => {
    const c = (x: object) => parseDiscoveryConfig({ ...base, carousel: { ...base.carousel, slides: [{ ...page.NEW_SLIDE, src: '/a.webp' }], ...x } }).carousel;
    for (const o of page.WIDTHS) expect(c({ width: o.id }).width).toBe(o.id);
    for (const o of page.HEIGHTS) expect(c({ height: o.id }).height).toBe(o.id);
    for (const o of page.TRANSITIONS) expect(c({ transition: o.id }).transition).toBe(o.id);
    for (const [field, list] of [['objectFit', page.FITS], ['overlayPosition', page.PLACES], ['ctaStyle', page.BUTTONS]] as const) for (const o of list) expect(c({ slides: [{ ...page.NEW_SLIDE, src: '/a.webp', [field]: o.id }] }).slides[0]![field]).toBe(o.id);
  });
  it('refuses parts that the server would leave out, and says which tile moved', () => {
    expect(page.configProblem({ ...base, carousel: { ...base.carousel, slides: [page.NEW_SLIDE] } })).toContain('Banner 1');
    const tiles = [{ ...page.NEW_TILE, label: 'Biryani', slug: 'biryani' }];
    const old = { ...base, whatsOnYourMind: { ...base.whatsOnYourMind, tiles } };
    const now = { ...old, whatsOnYourMind: { ...old.whatsOnYourMind, tiles: [{ ...tiles[0]!, slug: 'dum biryani' }] } };
    expect(page.renames(old, now)).toEqual([{ from: 'biryani', to: 'dum-biryani' }]);
    expect(page.configProblem({ ...old, whatsOnYourMind: { ...old.whatsOnYourMind, tiles: [tiles[0]!, tiles[0]!] } })).not.toBeNull();
  });
});
