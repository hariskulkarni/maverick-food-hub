/**
 * Draws a ticket page as black dots, so a receipt printer prints exactly what the preview shows,
 * in any language and with the ₹ sign, whatever fonts the printer has.
 */
import { DOTS, MAX_DOTS_HIGH, packBits, type Raster } from './printers';

/** Dots per CSS pixel. */
const SCALE = 2;
const graphemes = (s: string) =>
  'Segmenter' in Intl ? [...new Intl.Segmenter().segment(s)].map((g) => ({ text: g.segment, at: g.index })) : [...s.matchAll(/./gsu)].map((m) => ({ text: m[0], at: m.index! }));

async function load(html: string, width: number): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Same origin so it can be measured; no scripts.
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:600px;border:0`;
  frame.srcdoc = html;
  const ready = new Promise((done) => frame.addEventListener('load', done, { once: true }));
  document.body.appendChild(frame);
  await ready;
  return frame;
}

function draw(root: HTMLElement, win: Window & typeof globalThis, widthDots: number): Raster {
  const box = root.getBoundingClientRect();
  const height = Math.min(MAX_DOTS_HIGH, Math.max(8, Math.ceil(box.height * SCALE)));
  const canvas = document.createElement('canvas');
  canvas.width = widthDots;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser could not draw the ticket.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, widthDots, height);
  ctx.fillStyle = ctx.strokeStyle = '#000';
  ctx.scale(SCALE, SCALE);
  ctx.translate(0, -box.top);

  const range = root.ownerDocument.createRange();
  const texts = root.ownerDocument.createTreeWalker(root, win.NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const css = win.getComputedStyle(node.parentElement!);
    ctx.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const put = (text: string, at: number) => {
      range.setStart(node!, at);
      range.setEnd(node!, at + text.length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      if (rects.length > 1) return false;
      const m = ctx.measureText(text);
      const [r] = rects;
      if (r) ctx.fillText(text, r.left, r.top + (r.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent);
      return true;
    };
    for (const word of (node.nodeValue ?? '').matchAll(/\S+/g)) {
      // A word broken over two lines is drawn letter by letter.
      if (!put(word[0], word.index!)) for (const g of graphemes(word[0])) put(g.text, word.index! + g.at);
    }
  }

  // The logo. Drawn from its paths, so it is as sharp as the printer can be.
  for (const svg of root.querySelectorAll('svg')) {
    const r = svg.getBoundingClientRect();
    ctx.save();
    ctx.translate(r.left, r.top);
    ctx.scale(r.width / svg.viewBox.baseVal.width, r.height / svg.viewBox.baseVal.height);
    for (const p of svg.querySelectorAll('path')) ctx.fill(new Path2D(p.getAttribute('d')!), p.getAttribute('fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero');
    ctx.restore();
  }

  for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const css = win.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const line = (style: string, width: string, x1: number, y1: number, x2: number, y2: number) => {
      const w = parseFloat(width);
      if (style === 'none' || !(w > 0)) return;
      ctx.lineWidth = w;
      ctx.setLineDash(style === 'dashed' ? [3, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    const half = (w: string) => parseFloat(w) / 2 || 0;
    line(css.borderTopStyle, css.borderTopWidth, r.left, r.top + half(css.borderTopWidth), r.right, r.top + half(css.borderTopWidth));
    line(css.borderBottomStyle, css.borderBottomWidth, r.left, r.bottom - half(css.borderBottomWidth), r.right, r.bottom - half(css.borderBottomWidth));
    line(css.borderLeftStyle, css.borderLeftWidth, r.left + half(css.borderLeftWidth), r.top, r.left + half(css.borderLeftWidth), r.bottom);
    line(css.borderRightStyle, css.borderRightWidth, r.right - half(css.borderRightWidth), r.top, r.right - half(css.borderRightWidth), r.bottom);
  }
  return { width: widthDots, height, bits: packBits(ctx.getImageData(0, 0, widthDots, height).data, widthDots, height) };
}

/** One picture per copy. */
export async function rasterTicket(html: string, paper: keyof typeof DOTS): Promise<Raster[]> {
  const width = DOTS[paper];
  const frame = await load(html, width / SCALE);
  try {
    const doc = frame.contentDocument!;
    const win = frame.contentWindow as Window & typeof globalThis;
    await doc.fonts?.ready;
    const copies = [...doc.querySelectorAll<HTMLElement>('.copy')];
    return (copies.length ? copies : [doc.body]).map((el) => draw(el, win, width));
  } finally {
    frame.remove();
  }
}
