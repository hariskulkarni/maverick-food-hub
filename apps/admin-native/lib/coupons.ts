/** Coupons and coupon campaigns: the rules of the website's forms, and the words of the poster. Pure; tests of apps/web read this file. */
import { day, money } from './format';

// ── Numbers and times of a form ─────────────────────────────────────────────
/** Empty is 0; anything that is not a plain number with at most two decimals is NaN. */
export const num = (text: string) => { const s = text.trim(); return s === '' ? 0 : /^-?\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };
export const text = (v: number | string | null | undefined) => (v === null || v === undefined || Number(v) === 0 ? '' : String(Number(v)));
/** What is wrong with a typed number, or null. An empty field counts as 0. */
export function wrongNumber(typed: string, min: number, max: number, whole = false): string | null {
  const v = num(typed);
  if (v >= min && v <= max && (!whole || Number.isInteger(v))) return null;
  const to = max.toLocaleString('en-IN');
  return whole ? `Enter a whole number from ${min} to ${to}.` : min === 0 ? `Enter a number up to ${to}.` : `Enter a number above 0, up to ${to}.`;
}
/** More than nothing: one paisa is the smallest step. */
export const SOME = 0.01;
/** Only the lines that say something. */
export const wrongs = (all: Record<string, string | null | false>) => Object.fromEntries(Object.entries(all).filter((x): x is [string, string] => !!x[1]));

/** From and until are instants (ISO) or null, as WhenField gives them. */
export const badEnd = (from: string | null, to: string | null) => !!from && !!to && Date.parse(to) <= Date.parse(from) && 'The end must be after the start.';

export const times = (n: number) => (n === 1 ? 'Once' : `${n} times`);

// ── Coupons ─────────────────────────────────────────────────────────────────
export interface Coupon {
  id: string; code: string; description: string | null; flatOff: string | number | null; percentOff: number | null; minOrderAmount: string | number | null; maxDiscount: string | number | null;
  usageLimit: number | null; usedCount: number; perUserLimit: number; validFrom: string; validTo: string | null; isActive: boolean;
}
export type Rule = 'NONE' | 'FIRST_ORDER' | 'AFTER';
/** The rule of a coupon is saved in front of its description, as the website does it. */
export function ruleOf(description: string | null | undefined): { rule: Rule; n: number } {
  if (description?.startsWith('[FIRST_ORDER]')) return { rule: 'FIRST_ORDER', n: 1 };
  const after = /^\[AFTER:(\d+)\]/.exec(description ?? '');
  return after ? { rule: 'AFTER', n: Number(after[1]) || 1 } : { rule: 'NONE', n: 1 };
}
export const plainDescription = (d: string | null | undefined) => (d ?? '').replace(/^\[(FIRST_ORDER|BIRTHDAY|CUSTOM|AFTER:\d+)\]\s*/, '');
export const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '');

export function couponLook(c: Pick<Coupon, 'isActive' | 'validFrom' | 'validTo'>, now = Date.now()) {
  if (c.validTo && new Date(c.validTo).getTime() < now) return { label: 'Expired', tone: 'neutral' } as const;
  if (!c.isActive) return { label: 'Off', tone: 'neutral' } as const;
  return new Date(c.validFrom).getTime() > now ? ({ label: 'Starts later', tone: 'info' } as const) : ({ label: 'Active', tone: 'success' } as const);
}
const percent = (v: number, cap: number | null) => (cap ? `${v}% off (max ${money(cap)})` : `${v}% off`);
export const couponOff = (c: Coupon) => (Number(c.flatOff) ? `${money(c.flatOff)} off` : c.percentOff ? percent(c.percentOff, Number(c.maxDiscount) || null) : '—');
export const period = (from: string, to: string | null) => (to ? `${day(from)} – ${day(to)}` : `From ${day(from)}, no end`);

export interface CouponDraft { code: string; description: string; kind: 'FLAT' | 'PERCENT'; flat: string; percent: string; cap: string; min: string; perUser: string; total: string; from: string | null; to: string | null; active: boolean; rule: Rule; n: string }
export function couponDraft(c?: Coupon): CouponDraft {
  const { rule, n } = ruleOf(c?.description);
  return {
    code: c?.code ?? '', description: plainDescription(c?.description), kind: c?.percentOff ? 'PERCENT' : 'FLAT', flat: c ? text(c.flatOff) : '50', percent: c?.percentOff ? text(c.percentOff) : '10', cap: text(c?.maxDiscount), min: text(c?.minOrderAmount),
    perUser: String(c?.perUserLimit ?? 1), total: c ? text(c.usageLimit) : '1000', from: c?.validFrom ?? null, to: c?.validTo ?? null, active: c?.isActive ?? true, rule, n: String(n),
  };
}
export const couponErrors = (d: CouponDraft) => wrongs({
  code: !/^[A-Z0-9_-]{2,40}$/.test(d.code) && 'Use 2 to 40 letters, numbers, - or _ without spaces.',
  flat: d.kind === 'FLAT' && wrongNumber(d.flat, SOME, 100_000),
  percent: d.kind === 'PERCENT' && wrongNumber(d.percent, SOME, 100),
  cap: d.kind === 'PERCENT' && wrongNumber(d.cap, 0, 1_000_000),
  min: wrongNumber(d.min, 0, 1_000_000),
  perUser: wrongNumber(d.perUser, 1, 1_000_000_000, true),
  total: d.total.trim() !== '' && wrongNumber(d.total, 1, 1_000_000_000, true),
  n: d.rule === 'AFTER' && wrongNumber(d.n, 1, 1_000_000_000, true),
  to: badEnd(d.from, d.to),
});
export function couponBody(d: CouponDraft) {
  const rule = d.rule === 'FIRST_ORDER' ? '[FIRST_ORDER]' : d.rule === 'AFTER' ? `[AFTER:${num(d.n)}]` : '';
  return {
    code: d.code, description: [rule, d.description.trim()].filter(Boolean).join(' ') || null,
    flatOff: d.kind === 'FLAT' ? num(d.flat) : null, percentOff: d.kind === 'PERCENT' ? num(d.percent) : null, maxDiscount: (d.kind === 'PERCENT' && num(d.cap)) || null, minOrderAmount: num(d.min) || null,
    perUserLimit: num(d.perUser), usageLimit: d.total.trim() === '' ? null : num(d.total),
    validFrom: d.from, validTo: d.to, isActive: d.active,
  };
}
/** Codes are unique across all restaurants, so the welcome code carries a part of this restaurant's name. */
export const welcomeCode = (name: string) => ['WELCOME50', name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)].filter(Boolean).join('-');
export const welcomeBody = (code: string) => ({ code, description: '[FIRST_ORDER] Welcome offer — ₹50 off your first order', flatOff: 50, minOrderAmount: 250, perUserLimit: 1, usageLimit: 1000, isActive: true });

// ── Campaigns ───────────────────────────────────────────────────────────────
export type Lifecycle = 'active' | 'paused' | 'expired' | 'draft';
export interface Discount { discountType: string; discountValue: number; maxDiscount: number | null }
export interface Campaign extends Discount {
  id: string; name: string; description: string | null; codePrefix: string; channel: string; minOrderAmount: number | null; maxUses: number | null; perUserLimit: number;
  validFrom: string; expiresAt: string | null; distributedCount: number; status: string; lifecycle: Lifecycle; offer: { code: string | null; redemptions: number } | null; conversionRate: number;
}
export interface Campaigns { campaigns: Campaign[]; kpis: { activeCount: number; redemptionsThisMonth: number; revenueThisMonth: number; avgConversionRate: number } }
export const campaignOff = (c: Discount) => (c.discountType === 'PERCENTAGE' ? percent(c.discountValue, c.maxDiscount) : `${money(c.discountValue)} off`);
export const channelName = (channel: string) => (channel === 'DINE_IN_TO_ONLINE' ? 'Dine-in → Online' : 'Online → Dine-in');
export const LIFE = { active: { label: 'Active', tone: 'success' }, paused: { label: 'Paused', tone: 'warning' }, expired: { label: 'Expired', tone: 'neutral' }, draft: { label: 'Draft', tone: 'info' } } as const;
export const rate = (v: number) => `${(v * 100).toFixed(1)}%`;

export interface CampaignDraft { name: string; description: string; prefix: string; type: 'PERCENTAGE' | 'FIXED'; value: string; cap: string; min: string; perUser: string; uses: string; from: string | null; to: string | null; given: string; status: string }
export const campaignDraft = (c?: Campaign): CampaignDraft => ({
  name: c?.name ?? '', description: c?.description ?? '', prefix: c?.codePrefix ?? '', type: c?.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE', value: text(c?.discountValue), cap: text(c?.maxDiscount), min: text(c?.minOrderAmount),
  perUser: String(c?.perUserLimit ?? 1), uses: text(c?.maxUses), from: c?.validFrom ?? null, to: c?.expiresAt ?? null, given: text(c?.distributedCount), status: c?.status ?? 'ACTIVE',
});
/** After it was made only the name, the description, the number given out and the state can change. */
export const campaignErrors = (d: CampaignDraft, isNew: boolean) => wrongs({
  name: d.name.trim().length < 2 && 'Enter a name of at least 2 letters.',
  given: wrongNumber(d.given, 0, 1_000_000_000, true),
  ...(isNew && {
    prefix: !/^[A-Z0-9]{2,16}$/.test(d.prefix) && 'Use 2 to 16 letters and numbers.',
    value: wrongNumber(d.value, SOME, d.type === 'PERCENTAGE' ? 100 : 1_000_000),
    cap: d.type === 'PERCENTAGE' && wrongNumber(d.cap, 0, 1_000_000),
    min: wrongNumber(d.min, 0, 1_000_000),
    perUser: wrongNumber(d.perUser, 1, 1_000_000_000, true),
    uses: wrongNumber(d.uses, 0, 1_000_000_000, true),
    to: badEnd(d.from, d.to),
  }),
});
export const campaignBody = (d: CampaignDraft, isNew: boolean) => ({
  name: d.name.trim(), description: d.description.trim() || null, distributedCount: num(d.given),
  ...(isNew
    ? {
        codePrefix: d.prefix, channel: 'DINE_IN_TO_ONLINE', discountType: d.type, discountValue: num(d.value), maxDiscount: (d.type === 'PERCENTAGE' && num(d.cap)) || null, minOrderAmount: num(d.min) || null,
        maxUses: num(d.uses) || null, perUserLimit: num(d.perUser), validFrom: d.from, expiresAt: d.to,
      }
    : { status: d.status }),
});

export interface Report {
  from: string; to: string; name: string; channel: string; code: string; maxUses: number | null; distributed: number; redeemed: number; totalDiscount: number; revenue: number; netRoi: number; conversionRate: number; onlineCount: number; dineInCount: number;
  recent: { id: string; at: string; phone: string; orderCode: string | null; dineIn: boolean; total: number; amountOff: number }[];
}

// ── The poster ──────────────────────────────────────────────────────────────
export interface Poster extends Discount { restaurantName: string; name: string; channel: string; minOrderAmount: number | null; perUserLimit: number; validFrom: string; expiresAt: string | null; code: string; url: string; qr: string; brand: string; site: string }
export function posterWords(p: Poster) {
  const off = p.discountType === 'PERCENTAGE' ? `${p.discountValue}% off${p.maxDiscount ? ` (max ${money(p.maxDiscount)})` : ''}` : `${money(p.discountValue)} off`;
  return {
    headline: `Get ${off} your next order`,
    how: p.channel === 'DINE_IN_TO_ONLINE' ? 'Order online at the link below — enter the code at checkout' : 'Scan this QR when you next visit — show it at the counter',
    small: [
      ...(p.minOrderAmount ? [`Minimum order ${money(p.minOrderAmount)}.`] : []),
      ...(p.perUserLimit > 0 ? [p.perUserLimit === 1 ? 'Limit 1 use per customer.' : `Limit ${p.perUserLimit} uses per customer.`] : []),
      p.expiresAt ? `Valid ${day(p.validFrom)} through ${day(p.expiresAt)}.` : `Valid ${day(p.validFrom)} onwards.`,
      'Terms & conditions apply. Cannot be combined with other offers.',
    ],
  };
}
const safe = (s: string) => s.replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`);
/** One A4 page. `say` translates the app's own words; names and the code stay as they are. */
export function posterHtml(p: Poster, say: (text: string) => string = (x) => x) {
  const w = posterWords(p);
  const own = (s: string) => safe(say(s));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:sans-serif;color:#000;background:#fff;-webkit-print-color-adjust:exact}
.p{height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;overflow:hidden}
.r{font-size:2vw;letter-spacing:.3em;text-transform:uppercase;color:#555}h1{font-size:6vw;line-height:1.15;margin:1.5vh 0;overflow-wrap:anywhere}.h{font-size:3.4vw;font-weight:600}
img{width:42vw;height:42vw}.u{font-size:1.8vw;color:#555;overflow-wrap:anywhere}.l{margin-top:2vh;font-size:2.2vw;color:#555}
.c{display:inline-block;margin-top:1vh;padding:1.2vh 3vw;border:3px dashed #333;border-radius:8px;font:700 6vw monospace;letter-spacing:.08em;overflow-wrap:anywhere}.w{font-size:2.6vw}.s{margin-top:2vh;font-size:1.8vw;line-height:1.6;color:#555}.b{margin-top:2vh;font-size:2.2vw}
</style></head><body><div class="p"><div><div class="r">${safe(p.restaurantName)}</div><h1>${safe(p.name)}</h1><div class="h">${own(w.headline)}</div></div>
<div><img src="${safe(p.qr)}"><div class="u">${safe(p.url)}</div><div class="l">${own('Coupon code')}</div><div class="c">${safe(p.code)}</div></div>
<div><div class="w">${own(w.how)}</div><div class="s">${w.small.map(own).join('<br>')}</div><div class="b">${safe(`${p.brand} · ${p.site}`)}</div></div></div></body></html>`;
}
