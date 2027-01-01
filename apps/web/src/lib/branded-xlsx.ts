/** One look for every Excel report: logo, what it is, for whom, the period, then a styled table. Used by server and browser. */
import ExcelJS from 'exceljs';
import { brand } from './brand';
import { LOGO_PNG } from './brand-logo-png';
import { BRAND_SITE, LOGO, PRINT_COLOURS } from './brand-print';
import { formatIst } from './ist';

const argb = (hex: string) => `FF${hex.slice(1)}`;
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function newWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = wb.company = brand.name;
  return wb;
}

/** White on the brand colour. */
export function styleHeader(row: ExcelJS.Row): void {
  row.height = 20;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(PRINT_COLOURS.primary) } };
    cell.alignment = { vertical: 'middle' };
  });
}

/** The logo on row 1 of a sheet. */
export function addLogo(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): void {
  const height = 28;
  ws.getRow(1).height = 30;
  ws.addImage(wb.addImage({ base64: LOGO_PNG, extension: 'png' }), {
    tl: { col: 0.1, row: 0.1 }, ext: { width: Math.round((height * LOGO.width) / LOGO.height), height }, editAs: 'absolute',
  });
}

export interface ReportHead { title: string; /** The restaurant, or nothing for Flavrly itself. */ owner?: string; period?: string }

/** Rows 1 to 4: logo, report name, for whom, period and time. The table starts on row 5. */
export function addReportHead(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, { title, owner = brand.name, period }: ReportHead): void {
  addLogo(wb, ws);
  ws.addRow([title]).font = { bold: true, size: 14, color: { argb: argb(PRINT_COLOURS.primary) } };
  ws.addRow([owner]).font = { bold: true, color: { argb: argb(PRINT_COLOURS.ink) } };
  ws.addRow([[period && `Period: ${period}`, `Made: ${formatIst(new Date())} IST`, BRAND_SITE].filter(Boolean).join('   ·   ')]).font = { size: 9, color: { argb: argb(PRINT_COLOURS.muted) } };
}
export const HEADER_ROW = 5;

const WORDS: Record<string, string> = { gmv: 'GMV', cod: 'COD', ist: '(IST)', utc: '(UTC)', id: 'ID', sla: 'SLA', gps: 'GPS', p50: 'P50', p90: 'P90', pct: '%' };
/** deliveredAtIst → Delivered at (IST). Headers that already are words stay as they are. */
export function readableHeader(h: string): string {
  if (!/^[a-z][A-Za-z0-9_]*$/.test(h)) return h;
  const words = h.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').map((w) => WORDS[w] ?? w);
  return words.join(' ').replace(/^[a-z]/, (c) => c.toUpperCase());
}

/** Excel has no time zones, so the clock time in India is written as if it were UTC. */
const istClock = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000);

const MONEY = '#,##0.00';

/** Reports hand over amounts and dates as text; give Excel real numbers and dates. Any other text stays text, never a formula. */
export function xlsxCell(v: unknown): { value: string | number | boolean | Date | null; numFmt?: string } {
  if (v === null || v === undefined || v === '') return { value: null };
  if (typeof v === 'boolean') return { value: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { value: v } : { value: v, numFmt: MONEY };
  if (v instanceof Date) return { value: istClock(v), numFmt: 'dd mmm yyyy hh:mm' };
  const s = String(v);
  if (/^-?\d{1,12}\.\d\d$/.test(s)) return { value: Number(s), numFmt: MONEY };
  if (/^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s))) return { value: new Date(s), numFmt: 'dd mmm yyyy' };
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(s) && !Number.isNaN(Date.parse(s))) return { value: istClock(new Date(s)), numFmt: 'dd mmm yyyy hh:mm' };
  return { value: s };
}

/** Freezes the table header, adds the filter, and sets up printing. */
export function finishTable(ws: ExcelJS.Worksheet, headerRow: number, columns: number): void {
  styleHeader(ws.getRow(headerRow));
  ws.views = [{ state: 'frozen', ySplit: headerRow }];
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: Math.max(headerRow, ws.rowCount), column: columns } };
  ws.pageSetup = { paperSize: 9, orientation: columns > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${headerRow}:${headerRow}` };
  ws.headerFooter = { oddFooter: `&L${brand.name} · ${BRAND_SITE}&RPage &P of &N` };
}

export interface Report extends ReportHead { headers: string[]; rows: unknown[][]; sheetName?: string }

export async function reportXlsx(r: Report): Promise<ArrayBuffer> {
  const wb = newWorkbook();
  const ws = wb.addWorksheet(r.sheetName ?? 'Report');
  addReportHead(wb, ws, r);
  const headers = r.headers.map(readableHeader);
  // Room for the filter arrow beside each name.
  const widths = headers.map((h) => Math.max(11, h.length + 5));
  ws.addRow(headers);
  const table = r.rows.map((values) => values.map(xlsxCell));
  // 356 and 288.80 in one column: both get two decimals.
  const money = headers.map((_, i) => table.some((cells) => cells[i]?.numFmt === MONEY));
  for (const cells of table) {
    const row = ws.addRow(cells.map((c) => c.value));
    cells.forEach((c, i) => {
      const numFmt = c.numFmt ?? (money[i] && typeof c.value === 'number' ? MONEY : undefined);
      if (numFmt) row.getCell(i + 1).numFmt = numFmt;
      const length = c.value instanceof Date ? c.numFmt!.length : String(c.value ?? '').length;
      widths[i] = Math.min(50, Math.max(widths[i] ?? 11, length + 3));
    });
  }
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  finishTable(ws, HEADER_ROW, headers.length);
  return (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer;
}
