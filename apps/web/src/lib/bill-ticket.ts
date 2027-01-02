/** The bill as a receipt, for a saved printer. Same amounts as the invoice PDF (server/exports.ts invoiceContent). */
import { brand } from './brand';
import { BRAND_SITE, blackLogoSvg } from './brand-print';
import { formatIst } from './ist';
import { PAPER, escape } from './kot-ticket';
import type { Paper } from './printers';
import { isTestCode } from './utils';

export interface Bill {
  title: string; seller: string[]; lines: [label: string, amount: number][]; total: number;
  restaurantName: string; branchName: string; /** Delivery, pickup or the table. */ service: string; code: string; placedAt: Date; customer: string; address?: string | null; payment: string;
  items: { name: string; quantity: number; amount: number }[];
}

const rs = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function renderBillHtml(b: Bill, paper: Paper, copies: number, print: boolean): string {
  const { width, scale, css } = PAPER[paper];
  const px = (n: number) => `${Math.round(n * scale * 10) / 10}px`;
  const small = (t?: string | null) => (t ? `<div class="s">${escape(t)}</div>` : '');
  const money = ([label, amount]: [string, number]) => `<tr><td>${escape(label)}</td><td>${rs(amount)}</td></tr>`;
  const one = `${isTestCode(b.code) ? '<div class="test">TEST ORDER</div>' : ''}<div class="logo">${blackLogoSvg(Math.round(22 * scale))}</div><h1>${escape(b.restaurantName)}</h1>${b.branchName === b.restaurantName ? '' : small(b.branchName)}${b.seller.map(small).join('')}
<h2>${escape(b.title)}</h2>${small(`${b.code} · ${formatIst(b.placedAt)}`)}${small(b.service)}${small(b.customer)}${small(b.address)}
<table>${b.items.map((i) => `<tr><td>${i.quantity} × ${escape(i.name)}</td><td>${rs(i.amount)}</td></tr>`).join('')}</table>
<table>${b.lines.map(money).join('')}</table>
<table class="t">${money(['Total', b.total])}</table>${small(b.payment)}${small(`Ordered on ${brand.name} · ${BRAND_SITE}`)}${small(brand.supportEmail)}`;
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Bill ${escape(b.code)}</title>
<style>
  body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;max-width:${width}px;margin:8px auto;padding:8px;color:#000;overflow-wrap:anywhere}
  h1{font-size:${px(16)};text-align:center;margin:0 0 4px} h2{font-size:${px(13)};text-align:center;margin:8px 0 2px}
  .logo{text-align:center;margin-bottom:6px}
  .test{font-size:${px(22)};text-align:center;font-weight:700;border:3px solid #000;padding:4px;margin-bottom:8px}
  .s{font-size:${px(12)};text-align:center}
  table{width:100%;border-collapse:collapse;margin-top:6px;font-size:${px(13)};border-top:1px dashed #000}
  td{padding:2px 0;vertical-align:top} td+td{text-align:right;white-space:nowrap;padding-left:8px}
  .t{font-size:${px(16)};font-weight:700;margin-bottom:6px;border-bottom:1px dashed #000}
  @media print{ body{margin:0} }${css}
  .copy{break-after:page} .copy:last-child{break-after:auto}
</style>${print ? '<script src="/kot-print.js"></script>' : ''}</head>
<body>${`<section class="copy">${one}</section>`.repeat(copies)}</body></html>`;
}
