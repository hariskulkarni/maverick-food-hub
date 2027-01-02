/** The invoice as a branded A4 PDF. What it says comes from invoiceContent in exports.ts; this file only draws it. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { brand } from '@/lib/brand';
import { BRAND_SITE, LOGO, PRINT_COLOURS as C } from '@/lib/brand-print';
import { RESIZABLE } from '@/lib/image-loader';
import { formatIst } from '@/lib/ist';
import { legalLines } from '@/lib/legal';
import { isTestCode } from '@/lib/utils';

export interface InvoiceDocument {
  title: string; seller: string[]; lines: [label: string, amount: number][]; total: number;
  restaurantName: string; branchName: string; restaurantLogo?: Buffer | null;
  code: string; placedAt: Date; orderType: string; payment: string; paymentState: string;
  customer: string[]; address?: string | null;
  items: { name: string; quantity: number; price: number; amount: number }[];
}

// Plus Jakarta Sans and Noto Sans, SIL Open Font License (fonts/OFL.txt). The PDF built-in fonts have no ₹ and no Indian script.
const FONT_FILES = { text: 'plus-jakarta-sans-500', bold: 'plus-jakarta-sans-700', telugu: 'noto-sans-telugu-500', hindi: 'noto-sans-devanagari-500' };
type Font = keyof typeof FONT_FILES;
let fonts: Record<Font, Buffer> | undefined;
const loadFonts = () => (fonts ??= Object.fromEntries(
  Object.entries(FONT_FILES).map(([k, f]) => [k, readFileSync(path.join(process.cwd(), 'src', 'server', 'fonts', `${f}.ttf`))]),
) as Record<Font, Buffer>);

/** What the two Plus Jakarta Sans files hold. */
const LATIN = /[\u0020-\u007e\u00a0-\u017e\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u20b9]/;
/**
 * Splits text by the font that has its letters. Emoji are left out.
 * shortcut: other scripts (Tamil, Urdu, …) print as "?"; add their Noto Sans file here when a restaurant needs one.
 */
export function fontRuns(text: string, bold = false): { font: Font; text: string }[] {
  const runs: { font: Font; text: string }[] = [];
  for (const ch of text.normalize('NFC')) {
    const last = runs.at(-1);
    const indic = last && (last.font === 'telugu' || last.font === 'hindi') ? last : null;
    let font: Font = bold ? 'bold' : 'text';
    let out = ch;
    if (/[\u0c00-\u0c7f]/.test(ch)) font = 'telugu';
    else if (/[\u0964\u0965\u200c\u200d]/.test(ch)) { if (!indic) continue; font = indic.font; }
    else if (/[\u0900-\u097f]/.test(ch)) font = 'hindi';
    else if (/\s/.test(ch)) out = ' ';
    else if (/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{M}\p{C}]/u.test(ch) && !LATIN.test(ch)) continue;
    else if (!LATIN.test(ch)) out = '?';
    if (last?.font === font) last.text += out;
    else runs.push({ font, text: out });
  }
  return runs;
}

/** A picture stored on this site as a small PNG, or null. Other hosts are never asked. */
export async function localLogo(url: string | null | undefined): Promise<Buffer | null> {
  if (!url || !RESIZABLE.test(url)) return null;
  return sharp(path.join(process.cwd(), 'public', url), { limitInputPixels: 100_000_000 })
    .rotate().resize(160, 160, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).png().toBuffer()
    .catch(() => null);
}

const rs = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const LEFT = 40;
const RIGHT = 555;
const WIDTH = RIGHT - LEFT;
/** Nothing but the footer goes below this. */
const BOTTOM = 762;

interface Style { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' }

export async function renderInvoicePdf(d: InvoiceDocument): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4', margin: 0, bufferPages: true, lang: 'en-IN',
    info: { Title: `${d.title} ${d.code}`, Author: d.restaurantName, Creator: brand.name },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((res, rej) => { doc.on('end', () => res(Buffer.concat(chunks))); doc.on('error', rej); });
  for (const [name, file] of Object.entries(loadFonts())) doc.registerFont(name, file);

  const widthOf = (text: string, { size = 9.5, bold }: Style) =>
    fontRuns(text, bold).reduce((w, r) => w + doc.font(r.font).fontSize(size).widthOfString(r.text), 0);
  /** Lines no wider than `width`. A word that is too long on its own is broken between letters. */
  const wrap = (text: string, width: number, style: Style): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      if (widthOf(line ? `${line} ${word}` : word, style) <= width) { line = line ? `${line} ${word}` : word; continue; }
      if (line) lines.push(line);
      line = '';
      for (const { segment } of widthOf(word, style) <= width ? [{ segment: word }] : new Intl.Segmenter().segment(word)) {
        if (line && widthOf(line + segment, style) > width) { lines.push(line); line = ''; }
        line += segment;
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  const lineHeight = (s: Style) => (s.size ?? 9.5) * 1.5;
  /** Draws wrapped text with its top at y and gives back the y below it. */
  const put = (text: string, x: number, y: number, width: number, style: Style = {}): number => {
    const { size = 9.5, color = C.ink, align } = style;
    for (const line of wrap(text, width, style)) {
      let at = align === 'right' ? x + width - widthOf(line, style) : x;
      for (const r of fontRuns(line, style.bold)) {
        doc.font(r.font).fontSize(size).fillColor(color).text(r.text, at, y + size * 1.1, { baseline: 'alphabetic', lineBreak: false });
        at += doc.widthOfString(r.text);
      }
      y += lineHeight(style);
    }
    return y;
  };
  const rule = (y: number, color: string = C.border, w = 0.75) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(w).strokeColor(color).stroke();
  const label = (text: string, x: number, y: number, width: number) => put(text.toUpperCase(), x, y, width, { size: 7.5, bold: true, color: C.muted });

  // Top: Flavrly on the left, what this paper is on the right.
  const scale = 28 / LOGO.height;
  doc.save().translate(LEFT, 36).scale(scale);
  const g = doc.linearGradient(0, 0, 64, 64);
  g.stop(0, '#f23e5c').stop(0.55, '#e0286f').stop(1, '#c026d3');
  doc.path(LOGO.square).fill(g);
  doc.path(LOGO.letter).fill('#fff').path(LOGO.dot).fill('#c7f250').path(LOGO.word).fill(C.ink);
  doc.restore();
  put(d.title, 250, 32, RIGHT - 250, { size: 16, bold: true, color: C.primary, align: 'right' });
  put(d.code, 250, 54, RIGHT - 250, { size: 10, bold: true, align: 'right' });
  rule(80, C.primary, 2);

  // The seller is the restaurant.
  const half = WIDTH / 2 - 12;
  const sellerX = d.restaurantLogo ? LEFT + 54 : LEFT;
  const sellerWidth = LEFT + half - sellerX;
  if (d.restaurantLogo) doc.image(d.restaurantLogo, LEFT, 96, { fit: [44, 44] });
  let left = label('Sold by', sellerX, 94, sellerWidth);
  left = put(d.restaurantName, sellerX, left, sellerWidth, { size: 13, bold: true });
  if (d.branchName !== d.restaurantName) left = put(d.branchName, sellerX, left, sellerWidth, { bold: true });
  for (const s of d.seller) left = put(s.replace(/ {2,}/g, ' · '), sellerX, left, sellerWidth, { size: 9, color: C.muted });
  const customerX = RIGHT - half;
  let right = label('Customer', customerX, 94, half);
  d.customer.forEach((s, i) => { right = put(s, customerX, right, half, i === 0 ? { size: 11, bold: true } : { size: 9, color: C.muted }); });
  if (d.address) right = put(d.address, customerX, right, half, { size: 9, color: C.muted });

  // Order details in one strip.
  let y = Math.max(left, right, 140) + 12;
  const facts: [string, string, number][] = [
    ['Order', d.code, 95], ['Placed', formatIst(d.placedAt), 125], ['Type', d.orderType, 85], ['Payment', d.payment, 105], ['Payment state', d.paymentState, 105],
  ];
  const factHeight = Math.max(...facts.map(([, v, w]) => wrap(v, w - 10, { size: 9, bold: true }).length)) * lineHeight({ size: 9 });
  doc.roundedRect(LEFT, y, WIDTH, factHeight + 26, 6).fill(C.tint);
  let x = LEFT + 10;
  for (const [name, value, w] of facts) {
    put(value, x, label(name, x, y + 7, w - 10), w - 10, { size: 9, bold: true });
    x += w;
  }
  y += factHeight + 44;

  const columns = [['Item', LEFT + 10, 265], ['Qty', 315, 40], ['Price', 360, 85], ['Amount', 450, 95]] as const;
  const tableHead = () => {
    doc.rect(LEFT, y, WIDTH, 22).fill(C.primary);
    columns.forEach(([name, cx, w], i) => put(name, cx, y + 4, w, { size: 9, bold: true, color: '#fff', align: i ? 'right' : 'left' }));
    y += 26;
  };
  const newPage = () => {
    doc.addPage();
    y = 40;
    put(`${d.title} ${d.code}`, LEFT, y, 250, { size: 9, bold: true, color: C.muted });
    put(d.restaurantName, 300, y, RIGHT - 300, { size: 9, color: C.muted, align: 'right' });
    y += 22;
  };
  tableHead();
  for (const i of d.items) {
    const height = wrap(i.name, columns[0][2], {}).length * lineHeight({});
    if (y + height + 6 > BOTTOM) { newPage(); tableHead(); }
    [i.name, String(i.quantity), rs(i.price), rs(i.amount)].forEach((text, n) => put(text, columns[n]![1], y, columns[n]![2], { align: n ? 'right' : 'left' }));
    y += height + 4;
    rule(y);
    y += 4;
  }

  // The money lines stay together.
  if (y + 10 + d.lines.length * 16 + 34 > BOTTOM) newPage();
  y += 8;
  for (const [name, amount] of d.lines) {
    put(name, 300, y, 160, { color: C.muted });
    put(rs(amount), 450, y, 95, { align: 'right' });
    y += 16;
  }
  y += 4;
  doc.roundedRect(290, y, RIGHT - 290, 28, 6).fill(C.tint);
  put('Total', 300, y + 5, 120, { size: 12, bold: true, color: C.primary });
  put(rs(d.total), 400, y + 5, 145, { size: 12, bold: true, color: C.primary, align: 'right' });

  const particulars = [brand.name, BRAND_SITE, ...(brand.supportEmail ? [brand.supportEmail] : []),
    // The website names the grievance officer; here it would push the footer off the page.
    ...legalLines().filter((l) => l.label !== 'Grievance officer').map((l) => `${l.label}: ${l.value}`)].join(' · ');
  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p++) {
    doc.switchToPage(p);
    rule(774);
    if (isTestCode(d.code)) put('TEST ORDER', LEFT, 14, WIDTH, { size: 12, bold: true, color: C.primary });
    const small = { size: 8, color: C.muted };
    const below = put(particulars, LEFT, 780, WIDTH - 80, small);
    put(`Page ${p + 1} of ${count}`, RIGHT - 80, 780, 80, { ...small, align: 'right' });
    const credit = 'Built and powered by Imaginarium X · imaginariumx.ca';
    put(credit, LEFT, below, WIDTH, small);
    doc.link(LEFT, below, widthOf(credit, small), 12, 'https://imaginariumx.ca');
  }
  doc.end();
  return done;
}
