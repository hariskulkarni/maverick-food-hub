/** The printed cards with a QR code. Pure: HTML for the print service of Android. */
export interface Poster { name: string; logo?: string; title: string; body: string; footer: string; png: string; url: string }
export const SIZES = {
  tent: { label: 'A5 table tent', mm: [148, 210] },
  insert: { label: 'A6 packaging insert', mm: [105, 148] },
} as const;
export type Size = keyof typeof SIZES;

/** The same words as the website's kit, a test compares them: the same ask for every guest, no incentive, no pressure. */
export const KIT_COPY = {
  title: 'How was your meal?',
  body: 'Scan to rate your order and, if you like, share a review on Google.',
  footer: 'Good or bad, your honest feedback helps us improve.',
};

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const points = (mm: number) => Math.round((mm * 72) / 25.4);

export function posterPage(p: Poster, size: Size): { html: string; width: number; height: number } {
  const [w, h] = SIZES[size].mm;
  const big = size === 'tent';
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:${w}mm ${h}mm;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;font-family:sans-serif}
main{width:${w}mm;height:${h - 1}mm;padding:8mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;overflow:hidden}
.logo{width:16mm;height:16mm;object-fit:cover;border-radius:2mm;margin-bottom:2mm}.name{font-size:${big ? 11 : 9}pt;letter-spacing:.2em;text-transform:uppercase;color:#555}
h1{font-size:${big ? 24 : 17}pt;line-height:1.15;margin:3mm 0 2mm}p{margin:0;font-size:${big ? 12 : 10}pt;line-height:1.35;color:#333}.qr{width:${big ? 85 : 60}mm;height:${big ? 85 : 60}mm}
.small{font-size:9pt;color:#444}.url{font-size:7pt;color:#777;margin-top:1mm;word-break:break-all}.brand{font-size:10pt;font-weight:700;margin-top:2mm;color:#111}
</style></head><body><main><div>${p.logo ? `<img class="logo" src="${esc(p.logo)}" alt="">` : ''}<div class="name">${esc(p.name)}</div><h1>${esc(p.title)}</h1><p>${esc(p.body)}</p></div>
<img class="qr" src="${esc(p.png)}" alt=""><div><p class="small">${esc(p.footer)}</p><p class="url">${esc(p.url)}</p><p class="brand">Flavrly</p></div></main></body></html>`;
  return { html, width: points(w), height: points(h) };
}
