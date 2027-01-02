/**
 * The printed kitchen ticket as one HTML page. The KOT route, the live preview and the
 * test print all use this, so what the settings page shows is what the printer gets.
 */
import { BRAND_SITE, blackLogoSvg } from './brand-print';
import { formatIst } from './ist';
import { FULFILLMENT_LABEL, itemOptions, type KotItemLike } from './kot';
import type { TicketSettings } from './kitchen-settings';
import { isCancelledStatus } from './order-actions';
import { isTestCode } from './utils';

export interface KotTicketItem extends KotItemLike {
  quantity: number;
  isFreebie?: boolean;
  /** What a combo is made of, per single combo. */
  parts?: { name: string; quantity: number }[] | null;
  category?: { name: string; sortOrder: number } | null;
}

export interface KotTicket {
  code: string;
  status: string;
  placedAt: Date;
  restaurantName: string;
  branchName: string;
  fulfillmentType: string;
  /** PHONE: a caller's order that staff typed in. */
  source?: string;
  tableName?: string | null;
  scheduledFor?: Date | null;
  customerName?: string | null;
  customerPhone?: string | null;
  /** How the order is paid, in words. Never an amount. */
  payment?: string | null;
  customerNotes?: string | null;
  items: KotTicketItem[];
}

export const escape = (s: string) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Adds up lines that are the same dish made the same way: name, options, note, gift and combo contents. */
export function combineItems(items: KotTicketItem[]): KotTicketItem[] {
  const byKey = new Map<string, KotTicketItem>();
  for (const i of items) {
    const key = JSON.stringify([i.name.trim(), itemOptions(i), i.notes?.trim() || null, !!i.isFreebie, i.parts ?? null]);
    const same = byKey.get(key);
    byKey.set(key, same ? { ...same, quantity: same.quantity + i.quantity } : i);
  }
  return [...byKey.values()];
}

/** Menu order of the categories; dishes without one (combos) come last. */
function byCategory(a: KotTicketItem, b: KotTicketItem): number {
  if (!a.category || !b.category) return Number(!a.category) - Number(!b.category);
  return a.category.sortOrder - b.category.sortOrder || a.category.name.localeCompare(b.category.name);
}

const TEXT_SCALE = { S: 0.85, M: 1, L: 1.3 };
/** Text width in px at 96 dpi. The paper size itself is chosen in the printer's own settings. */
export const PAPER = {
  '58': { width: 176, scale: 1, css: '\n  @page{margin:0}\n  @media print{ body{margin:0 auto} }\n  body{overflow-wrap:anywhere}' },
  '80': { width: 300, scale: 1, css: '' },
  A4: { width: 640, scale: 1.4, css: '\n  @page{size:A4;margin:12mm}\n  @media print{ body{margin:0 auto} }' },
};
/** Logo left, title right. */
const LOGO_ROW_CSS = '\n  .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}\n  .top h1{margin:0}\n  svg{flex:none}';
const MODIFIERS = {
  normal: 'font-weight:400',
  bold: 'font-weight:700',
  // Black on white with a frame: browsers often leave backgrounds out of a print.
  boxed: 'font-weight:700;border:2px solid #000;padding:1px 4px;margin:2px 0',
};

export function renderKotHtml(t: KotTicket, s: TicketSettings, opts: { print?: boolean } = {}): string {
  const paper = PAPER[s.paper];
  const px = (n: number) => `${Math.round(n * TEXT_SCALE[s.textSize] * paper.scale * 10) / 10}px`;
  const { show } = s;
  const cancelled = isCancelledStatus(t.status);
  const test = isTestCode(t.code);

  let items = s.combine ? combineItems(t.items) : t.items;
  if (s.itemOrder === 'category') items = [...items].sort(byCategory);
  // P1-10: every line carries its variant, modifiers, line note, combo constituents and a FREE GIFT tag.
  // No setting may hide any of these.
  const rows = items.map((i) => {
    const options = itemOptions(i);
    return `<tr><td>${i.quantity}</td><td>${escape(i.name)}${i.isFreebie ? ' <strong>[FREE GIFT]</strong>' : ''}`
      + (options ? `<div class="opt">${escape(options)}</div>` : '')
      + (i.parts ?? []).map((p) => `<div class="sub">↳ ${escape(p.name)} ×${p.quantity * i.quantity}</div>`).join('')
      + (i.notes ? `<div class="note">Note: ${escape(i.notes)}</div>` : '')
      + `</td></tr>`;
  }).join('');

  const service = [
    t.source === 'PHONE' ? 'Phone' : null,
    show.orderType ? FULFILLMENT_LABEL[t.fulfillmentType] ?? t.fulfillmentType : null,
    show.table && t.tableName ? `Table ${t.tableName}` : null,
    show.promisedTime && t.scheduledFor ? `Scheduled ${formatIst(t.scheduledFor, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : null,
  ].filter(Boolean).join(' · ');
  const customer = [show.customerName ? t.customerName : null, show.customerPhone ? t.customerPhone : null].filter(Boolean).join(' · ');

  const div = (cls: string, text: string | null | undefined | false) => (text ? `\n  <div class="${cls}">${escape(text)}</div>` : '');
  // Beside the title, so it takes no paper away from the dishes.
  const title = show.logo ? `<div class="top">${blackLogoSvg(Math.round(22 * paper.scale))}<h1>KOT</h1></div>` : '<h1>KOT</h1>';
  const copy = (n: number) => `
  ${title}${test ? div('void', 'TEST ORDER') : ''}${cancelled ? div('void', 'CANCELLED') : ''}${s.copies > 1 ? div('meta', `Copy ${n} of ${s.copies}`) : ''}${div('svc', s.header)}`
    + div('svc', show.restaurant && t.restaurantName)
    + div('meta', show.branch && t.branchName)
    + div('meta', show.placedAt ? `${t.code} · ${formatIst(t.placedAt)}` : t.code)
    + div('svc', service)
    + div('meta', customer)
    + div('meta', show.payment && t.payment)
    + `
  <table>${rows}</table>
  ${show.orderNotes && t.customerNotes ? `<p style="font-size:${px(12)};margin-top:8px"><strong>Notes:</strong> ${escape(t.customerNotes)}</p>` : ''}${div('svc', s.footer)}
  <div class="footer">— end of ticket${show.logo ? ` · ${escape(BRAND_SITE)}` : ''} —</div>
`;
  // A web page cannot tell the printer how many copies to make, so each copy is its own page.
  const body = s.copies > 1
    ? Array.from({ length: s.copies }, (_, n) => `\n<section class="copy">${copy(n + 1)}</section>`).join('') + '\n'
    : copy(1);

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>KOT ${escape(t.code)}</title>
<style>
  body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;max-width:${paper.width}px;margin:8px auto;padding:8px;color:#000}
  h1{font-size:${px(16)};text-align:center;margin:0 0 8px}
  .meta{font-size:${px(12)};text-align:center;color:#444}
  table{width:100%;border-collapse:collapse;margin-top:8px;font-size:${px(14)}}
  td{padding:4px 0;vertical-align:top;border-bottom:1px dashed #ccc}
  td:first-child{width:${px(30)};font-weight:700}
  .opt{font-size:${px(13)};${MODIFIERS[s.modifiers]}}
  .sub{font-size:${px(12)};color:#333;padding-left:8px}
  .note{font-size:${px(12)};color:#000;font-style:italic}
  .svc{font-size:${px(14)};text-align:center;font-weight:700;margin-top:4px}
  .footer{font-size:${px(11)};text-align:center;margin-top:12px;color:#777}
  @media print{ body{margin:0} }${paper.css}${cancelled || test ? `\n  .void{font-size:${px(22)};text-align:center;font-weight:700;border:3px solid #000;padding:4px;margin-bottom:8px}` : ''}${s.copies > 1 ? '\n  .copy{break-after:page}\n  .copy:last-child{break-after:auto}' : ''}${show.logo ? LOGO_ROW_CSS : ''}
</style>${opts.print === false ? '' : '<script src="/kot-print.js"></script>'}</head>
<body>${body}</body></html>`;
}
