/** Paper of a printed ticket. Pure. */
export interface SavedPrinter { branchId: string; kitchen: boolean; bill: boolean; kitchenDefault: boolean; billDefault: boolean; paper: '58' | '80' | 'A4'; copies: number }

/** Paper and copies of the branch's saved printer, as the website adds them; '' leaves it to the restaurant's ticket settings. */
export function savedPaper(printers: SavedPrinter[], branchId: string, kind: 'kot' | 'bill'): string {
  const can = printers.filter((p) => p.branchId === branchId && (kind === 'kot' ? p.kitchen : p.bill));
  const p = can.find((x) => (kind === 'kot' ? x.kitchenDefault : x.billDefault)) ?? can[0];
  return p ? `&paper=${p.paper}&copies=${p.copies}` : '';
}
/** The page that fits the ticket's own width (PAPER in the website's kot-ticket), in points: 58 mm, 80 mm or A4. */
export function pagePoints(html: string): { width: number; height: number } {
  const px = Number(/max-width:(\d+)px/.exec(html)?.[1] ?? 300);
  return { width: px < 250 ? 164 : px < 500 ? 227 : 595, height: 842 };
}
