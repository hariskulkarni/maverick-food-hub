/**
 * Menu import and export (CSV + Excel).
 *
 *   - parseMenuFile(buffer, filename)      rows out of a workbook or a simple one-sheet file
 *   - planImport(menu, branchId, file)     what those rows would do; no database
 *   - applyMenuImport(branchId, file)      does it, in one transaction that can be undone
 *   - exportMenuWorkbook(branchId)         the menu, or blank rows, as a workbook
 *   - problemWorkbook(menu, plan, file)    the rows that could not be used, with the reason
 *   - buildTemplateWorkbook(prefill)       the simple one-sheet template
 *
 * A row is matched by its ID first, then by name within its category (letter case and spaces do not count).
 * Anything less certain becomes a Question: that row waits, and nothing is saved, until a person answers.
 * An empty or missing column changes nothing; the word CLEAR empties an optional one.
 */

import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { addLogo, newWorkbook, styleHeader } from '@/lib/branded-xlsx';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { inflateRawSync } from 'node:zlib';
import { alike, nameKey, tidyName } from '@/lib/menu-names';
import { saysNonVeg } from '@/lib/veg-mark';
import { cleanPrice, parsePastedItems } from '@/lib/menu-paste';
import { safeMediaUrl } from '@/lib/safe-media-url';
import { INDIAN_MENU_CATALOG } from './indian-menu-catalog';
import {
  applyChanges, categoriesOf, childrenOf, cloneMenu, describeChanges, diffMenus, loadMenu, menuAction, newId, setRow,
  type Entry, type Menu, type MenuActionName, type Row, type Table,
} from './menu-history';

// ── Sheets and columns ───────────────────────────────────────────────────────

type Kind = 'id' | 'text' | 'photo' | 'money' | 'int' | 'yesno' | 'veg';
interface Col {
  field: string; header: string; kind: Kind;
  /** Other spellings of the header, as normalizeHeader writes them. */
  also?: string[];
  optional?: boolean; // may be emptied with CLEAR
  min?: number; max?: number; width?: number;
}
const MAX_PRICE = 99_999_999.99; // Decimal(10,2)
const ID: Col = { field: 'id', header: 'ID', kind: 'id', width: 8 };
const ITEM_ID: Col = { field: 'itemId', header: 'Item ID', kind: 'id', width: 8 };
const CATEGORY: Col = { field: 'category', header: 'Category', kind: 'text', also: ['categoryname'], max: 120 };
const ITEM_NAME: Col = { field: 'name', header: 'Item Name', kind: 'text', also: ['name', 'item', 'dish', 'dishname'], max: 120, width: 28 };
const AVAILABLE: Col = { field: 'isAvailable', header: 'Available', kind: 'yesno', also: ['isavailable'] };
const ORDER: Col = { field: 'sortOrder', header: 'Order', kind: 'int', also: ['sortorder'], min: -9999, max: 99_999 };
const PRICE: Col = { field: 'price', header: 'Price', kind: 'money', also: ['baseprice', 'rate', 'sellingprice', 'itemprice', 'pricers', 'priceinr'], min: 0, max: MAX_PRICE };
const PHOTO: Col = { field: 'imageUrl', header: 'Photo Link', kind: 'photo', also: ['photo', 'image', 'imageurl', 'imagelink'], optional: true, width: 30 };

const ITEM_COLS: Col[] = [
  ID, CATEGORY, ITEM_NAME,
  { field: 'description', header: 'Description', kind: 'text', also: ['desc'], optional: true, max: 2000, width: 40 },
  PRICE,
  { field: 'isVeg', header: 'Veg', kind: 'veg', also: ['vegnonveg', 'isveg', 'type'] },
  { field: 'spicyLevel', header: 'Spicy Level', kind: 'int', also: ['spice'], min: 0, max: 3 },
  { field: 'prepTimeMin', header: 'Prep Time (min)', kind: 'int', also: ['preptime'], min: 1, max: 180 },
  AVAILABLE,
  { field: 'isPopular', header: 'Popular', kind: 'yesno' },
  { field: 'isRecommended', header: 'Recommended', kind: 'yesno' },
  ORDER, PHOTO,
];

const SHEETS = {
  categories: { title: 'Categories', cols: [ID, { ...CATEGORY, also: ['categoryname', 'name'] }, ORDER, { field: 'isActive', header: 'Switched On', kind: 'yesno', also: ['active'] }, PHOTO] as Col[] },
  items: { title: 'Items', cols: ITEM_COLS },
  sizes: {
    title: 'Sizes',
    cols: [
      ID, ITEM_ID, CATEGORY, ITEM_NAME, { field: 'size', header: 'Size', kind: 'text', max: 120 },
      { field: 'price', header: 'Price', kind: 'money', min: 0, max: MAX_PRICE },
      { field: 'isDefault', header: 'Chosen First', kind: 'yesno', also: ['default'] }, AVAILABLE, ORDER,
    ] as Col[],
  },
  groups: {
    title: 'Add-on Groups',
    cols: [
      ID, ITEM_ID, CATEGORY, ITEM_NAME, { field: 'group', header: 'Group', kind: 'text', max: 120 },
      { field: 'minSelect', header: 'Choose At Least', kind: 'int', min: 0, max: 99 }, { field: 'maxSelect', header: 'Choose At Most', kind: 'int', min: 1, max: 99 },
      { field: 'required', header: 'Required', kind: 'yesno' }, ORDER,
    ] as Col[],
  },
  options: {
    title: 'Add-on Options',
    cols: [
      ID, { field: 'groupId', header: 'Group ID', kind: 'id', width: 8 }, CATEGORY, ITEM_NAME, { field: 'group', header: 'Group', kind: 'text', max: 120 },
      { field: 'option', header: 'Option', kind: 'text', max: 120 }, { field: 'priceDelta', header: 'Extra Price', kind: 'money', min: -MAX_PRICE, max: MAX_PRICE },
      { field: 'isDefault', header: 'Chosen First', kind: 'yesno', also: ['default'] }, AVAILABLE, ORDER,
    ] as Col[],
  },
};
export type SheetName = keyof typeof SHEETS;
export const SHEET_NAMES = Object.keys(SHEETS) as SheetName[];
/** A one-sheet file may have a row for each size of a dish. */
const LIST_COLS: Col[] = [...ITEM_COLS, { field: 'size', header: 'Size', kind: 'text', also: ['variant', 'variation', 'portion', 'sizename', 'variantname', 'variationname'], max: 120 }];
/** The columns a one-sheet file can be matched to by hand. */
export const ITEM_COLUMNS = LIST_COLS.map(({ field, header }) => ({ field, header }));

type Cell = string | number | boolean | null | undefined;
export interface SheetRow {
  /** Row number in the file. */
  row?: number;
  /** Cells that could not be read: the reasons, and what was typed. */
  problems?: string[];
  raw?: Record<string, string>;
  [field: string]: Cell | string[] | Record<string, string>;
}
export type MenuFile = Partial<Record<SheetName, SheetRow[]>>;
/** One dish. undefined = leave as it is, null = empty it. */
export interface MenuRow extends SheetRow {
  id?: string; category?: string; name?: string; description?: string | null; price?: number; isVeg?: boolean; spicyLevel?: number; prepTimeMin?: number;
  isAvailable?: boolean; isPopular?: boolean; isRecommended?: boolean; sortOrder?: number; imageUrl?: string | null;
}

const sheetSchema = (sheet: SheetName) => {
  const value = (c: Col) => {
    const v = c.kind === 'money' || c.kind === 'int' ? z.number() : c.kind === 'yesno' || c.kind === 'veg' ? z.boolean() : z.string().max(10_000);
    return c.optional ? v.nullish() : v.optional();
  };
  return z.array(z.object({
    row: z.number().int().optional(),
    problems: z.array(z.string().max(500)).max(20).optional(),
    raw: z.record(z.string(), z.string().max(10_000)).optional(),
    ...Object.fromEntries(SHEETS[sheet].cols.map((c) => [c.field, value(c)])),
  })).max(5000).optional() as unknown as z.ZodType<SheetRow[] | undefined>;
};
/** The rows of parseMenuFile when they come back from the browser. */
export const MenuFileSchema = z.object({
  categories: sheetSchema('categories'), items: sheetSchema('items'), sizes: sheetSchema('sizes'), groups: sheetSchema('groups'), options: sheetSchema('options'),
});

function normalizeHeader(h: string): string {
  return String(h ?? '').toLowerCase().replace(/[\s_()[\]/.,:*₹\uFEFF-]+/g, '');
}

const YES = ['yes', 'y', 'true', '1', 'available'];
const NO = ['no', 'n', 'false', '0', 'unavailable'];
const VEG = ['veg', 'vegetarian', 'yes', 'y', 'true', '1'];
const NON_VEG = ['nonveg', 'nonvegetarian', 'no', 'n', 'false', '0'];
const CLEAR = 'CLEAR';

/** A cell as its value: undefined when empty, null for CLEAR, or a reason why it cannot be used. */
function readCell(col: Col, text: string): { value?: Cell; problem?: string } {
  const t = text.trim();
  if (t === '') return {};
  if (/^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!)$/.test(t)) return { problem: `${col.header} has an error in the file (${t})` };
  if (t === CLEAR) return col.optional ? { value: null } : { problem: `${col.header} cannot be cleared` };
  if (col.kind === 'money' || col.kind === 'int') {
    const n = Number(cleanPrice(t) || NaN);
    return Number.isFinite(n) ? { value: n } : { problem: `${col.header} "${t.slice(0, 40)}" is not a number` };
  }
  if (col.kind === 'yesno' || col.kind === 'veg') {
    const word = t.toLowerCase().replace(/[\s-]+/g, '');
    const veg = col.kind === 'veg';
    if ((veg ? VEG : YES).includes(word)) return { value: true };
    if ((veg ? NON_VEG : NO).includes(word)) return { value: false };
    return { problem: `${col.header} must be ${veg ? 'Veg or Non-Veg' : 'Yes or No'}, not "${t.slice(0, 40)}"` };
  }
  return { value: unguard(t) };
}

/** Same rule as csvCell in reports/csv.ts: text a spreadsheet could run as a formula gets a leading '. */
const guard = (s: string) => (/^'*[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const unguard = (s: string) => (/^'+[=+\-@\t\r]/.test(s) ? s.slice(1) : s);

export function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'item';
}

/** A slug for `name` that is not in `used` (base, base-2, base-3, …); adds it to `used`. */
export function uniqueSlug(name: string, used: Set<string>): string {
  const base = slugify(name);
  let candidate = base;
  let n = 1;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${base}-${n}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Extract the printable text of a cell, even when ExcelJS gives us back a
 * formula, hyperlink, or rich-text object instead of a primitive. Without
 * this, headers like a hyperlinked "Item Name" become an opaque object and
 * never match a column.
 */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  const v = value as any;
  if (typeof v.text === 'string') return v.text; // hyperlink: { text, hyperlink }
  if (['string', 'number', 'boolean'].includes(typeof v.result)) return String(v.result); // formula
  if (Array.isArray(v.richText)) return v.richText.map((p: any) => p?.text ?? '').join(''); // rich text
  if (v instanceof Date) return v.toISOString();
  return typeof v.error === 'string' ? v.error : typeof v.result?.error === 'string' ? v.result.error : ''; // such as #N/A
}

/**
 * Find the worksheet to import from. We prefer the sheet literally named "Menu"
 * (matches the template), then the first VISIBLE sheet with data, then anything
 * non-empty. This is what saves users who downloaded the template, edited the
 * "How to use" sheet by mistake, or rearranged tabs.
 */
function pickDataSheet(wb: ExcelJS.Workbook): ExcelJS.Worksheet | null {
  if (wb.worksheets.length === 0) return null;
  const byName = wb.getWorksheet('Menu');
  if (byName && byName.rowCount > 0) return byName;
  for (const ws of wb.worksheets) {
    // ExcelJS uses `state: 'visible' | 'hidden' | 'veryHidden'`. Default is visible.
    const visible = (ws as any).state == null || (ws as any).state === 'visible';
    if (visible && ws.rowCount > 0) return ws;
  }
  return wb.worksheets[0] ?? null;
}

type ColMap = Record<string, number>; // field -> column number
const colsOf = (sheet: SheetName, list: boolean) => (list ? LIST_COLS : SHEETS[sheet].cols);
const matchColumns = (cols: Col[], row: ExcelJS.Row): ColMap => {
  const map: ColMap = {};
  row.eachCell({ includeEmpty: false }, (cell, n) => {
    const h = normalizeHeader(cellText(cell.value));
    const col = h && cols.find((c) => normalizeHeader(c.header) === h || c.also?.includes(h));
    if (col && !(col.field in map)) map[col.field] = n;
  });
  return map;
};

/** Rows in which the header is looked for: a logo, an address and blank rows above it are common. */
export const HEADER_ROWS = 20;
function findHeaderRow(ws: ExcelJS.Worksheet, sheet: SheetName, needCategory = true, list = false): { rowNumber: number; map: ColMap } | null {
  const cols = colsOf(sheet, list);
  const needed = sheet === 'categories' ? ['category'] : SHEETS[sheet].cols.map((c) => c.field).filter((f) => ['name', 'size', 'group', 'option'].includes(f) || (f === 'category' && needCategory));
  for (let r = 1; r <= Math.min(HEADER_ROWS, ws.rowCount); r++) {
    const map = matchColumns(cols, ws.getRow(r));
    if (needed.every((f) => f in map)) return { rowNumber: r, map };
  }
  return null;
}

const MAX_UNZIPPED_BYTES = 40 * 1024 * 1024;
const TOO_BIG = 'That workbook is too large once unpacked. Keep only the menu sheet and upload it again.';

/**
 * An .xlsx is a zip, and a few KB can unpack to gigabytes. Unpack every entry
 * with a hard total cap before ExcelJS does it without one. The sizes written in
 * the file are never trusted. Buffers without a zip directory are left for
 * ExcelJS to reject with its own message.
 */
export function assertUnzippedSizeOk(buf: Buffer, max = MAX_UNZIPPED_BYTES): void {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > buf.length) return;
  let at = buf.readUInt32LE(eocd + 16);
  // Any all-ones field sends the reader to a zip64 directory; no menu needs one.
  const zip64 = [4, 6, 8, 10].some((o) => buf.readUInt16LE(eocd + o) === 0xffff) || buf.readUInt32LE(eocd + 12) === 0xffffffff || at === 0xffffffff;
  if (zip64) throw new Error(TOO_BIG);
  if (at + 4 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('bad zip directory');
  let left = max;
  // Walk by signature like the reader ExcelJS uses; the stated entry count can lie.
  while (at + 46 <= buf.length && buf.readUInt32LE(at) === 0x02014b50) {
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const local = buf.readUInt32LE(at + 42);
    if (local + 30 > buf.length) throw new Error('bad zip directory');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (method === 0) left -= packed;
    else {
      try {
        // Read to the end of the file, not to the stated size, which could be understated.
        left -= inflateRawSync(buf.subarray(start), { maxOutputLength: Math.max(1, left) }).length;
      } catch (e) {
        if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new Error(TOO_BIG);
        throw e;
      }
    }
    if (left < 0) throw new Error(TOO_BIG);
    at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
}

/** The columns of a one-sheet file, and which of ours each one is used for. */
export interface FileColumns {
  headerRow: number; headers: { index: number; text: string }[]; map: ColMap;
  /** Columns and sheets of the file that this import does not use. */
  notRead: { columns: string[]; sheets: string[] };
}
/** Thrown when we cannot tell which column is which; the person matches them by hand. */
export class UnknownColumnsError extends Error {
  constructor(public columns: FileColumns) {
    super('We could not tell which column is which. Match your columns to ours, or start from a template.');
  }
}

function readRows(ws: ExcelJS.Worksheet, sheet: SheetName, headerRow: number, map: ColMap, list = false): SheetRow[] {
  const cols = colsOf(sheet, list).filter((c) => map[c.field]);
  const rows: SheetRow[] = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    // findRow, not getRow: getRow would create every missing row up to a far-away last one.
    const row = ws.findRow(r);
    if (!row) continue;
    const out: SheetRow = { row: r };
    const problems: string[] = [];
    const raw: Record<string, string> = {};
    let filled = false;
    for (const col of cols) {
      const cell = row.getCell(map[col.field]!).value;
      const text = cellText(cell);
      if (text.trim() === '') continue;
      if (col.field !== 'category' || sheet === 'categories') filled = true;
      // Excel turns 1/2 into 1 February.
      const { value, problem } = cell instanceof Date ? { problem: `Excel turned ${col.header} into a date. Format the cell as text and type it again` } : readCell(col, text);
      if (problem) { problems.push(problem); raw[col.field] = text.trim(); } else out[col.field] = value;
    }
    if (!filled) continue; // blank, or a template row with only its category
    rows.push(problems.length > 0 ? { ...out, problems, raw } : out);
  }
  return rows;
}

/** One list with a row for each size of a dish, as dishes and their sizes. Sizes below a dish may leave its name empty. */
function splitSizes(rows: SheetRow[]): MenuFile {
  const items: SheetRow[] = [];
  const sizes: SheetRow[] = [];
  const first = new Map<string, SheetRow>();
  let above: SheetRow = {};
  for (const { size, ...row } of rows) {
    if (size !== undefined && !row.name && !row.id) Object.assign(row, { id: above.id, name: above.name, category: row.category ?? above.category });
    above = row;
    const { price, isAvailable, problems, raw, ...dish } = row;
    const key = `${row.id ?? ''}::${nameKey(row.category)}::${nameKey(row.name)}`;
    if (size === undefined && raw?.size === undefined) { items.push(row); first.set(key, dish); continue; }
    const ofSize = (p: string) => /^(Price|Size|Available) /.test(p) || /turned (Price|Size|Available) into/.test(p);
    const mine = problems?.filter(ofSize);
    const others = problems?.filter((p) => !ofSize(p));
    sizes.push({ row: row.row, itemId: row.id, category: row.category, name: row.name, size, price, isAvailable, ...(mine?.length ? { problems: mine, raw } : {}) });
    const known = first.get(key);
    const { row: _, ...details } = dish;
    // A later row that says nothing new about the dish itself is only another size.
    if (known && !others?.length && Object.entries(details).every(([k, v]) => v === undefined || k === 'sortOrder' || nameKey(v) === nameKey(known[k]))) continue;
    first.set(key, known ?? dish);
    items.push(others?.length ? { ...dish, problems: others, raw } : dish);
  }
  return sizes.length > 0 ? { items, sizes } : { items };
}

/** Text of a CSV or a paste. Letters that were lost when the file was saved cannot be guessed back. */
function decodeText(buffer: Buffer): string {
  const text = new TextDecoder(buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(buffer);
  if (text.includes('\ufffd')) throw new Error('Some letters in that file cannot be read. In Excel choose Save As, then "CSV UTF-8" or .xlsx, and upload it again.');
  return text;
}

/**
 * Reads a CSV or .xlsx file. Our own workbook is read sheet by sheet;
 * anything else is one list of dishes. `pasted`: the buffer is text copied from a spreadsheet or a message.
 * `match` is the person's own choice of columns; headerRow 0 means the first row is already a dish.
 * Throws an Error with a USER-FACING message, which the route turns into a 422.
 */
export async function parseMenuFile(
  buffer: Buffer,
  filename: string,
  { match, needCategory = true, pasted = false }: { match?: { headerRow: number; map: ColMap }; needCategory?: boolean; pasted?: boolean } = {},
): Promise<{ file: MenuFile; columns?: FileColumns }> {
  if (pasted && !buffer.includes('\t')) {
    // Lines such as "Dal Fry 180", with no columns to match.
    return { file: { items: parsePastedItems(buffer.toString('utf8')).map((i, n) => ({ row: n + 1, name: i.name, price: readCell(PRICE, i.price).value })) } };
  }
  const wb = new ExcelJS.Workbook();
  const isCsv = filename.toLowerCase().endsWith('.csv');
  const text = isCsv || pasted ? decodeText(buffer) : null;
  try {
    if (text !== null) {
      // Cells stay as typed: a dish called 007 is not the number 7.
      await wb.csv.read(Readable.from(text), { map: (v) => v, ...(pasted ? { parserOptions: { delimiter: '\t' } } : {}) });
    } else {
      assertUnzippedSizeOk(buffer);
      await wb.xlsx.load(buffer as any);
    }
  } catch (e) {
    const msg = (e as Error)?.message ?? '';
    // ExcelJS throws "End of central directory record signature not found" for
    // non-xlsx blobs (e.g. .xls, .numbers, a renamed PDF). Translate.
    if (/central directory/i.test(msg) || /not a valid zip/i.test(msg)) {
      throw new Error('That file isn\'t a valid .xlsx workbook. If it\'s an older .xls, open it in Excel and "Save As .xlsx" first.');
    }
    if (msg === TOO_BIG) throw e;
    if (/encrypted/i.test(msg) || /password/i.test(msg)) {
      throw new Error('This workbook is password-protected. Remove the password and re-upload.');
    }
    throw new Error('Could not read that file. Try re-saving it from Excel/Sheets and uploading again.');
  }

  const bySheet = (name: SheetName) => wb.worksheets.find((w) => w.name.trim().toLowerCase() === SHEETS[name].title.toLowerCase() && w.rowCount > 0);
  // An "Items" sheet on its own may be anyone's file, and is read as one list.
  if (!isCsv && !pasted && bySheet('items') && SHEET_NAMES.filter(bySheet).length > 1) {
    const file: MenuFile = {};
    for (const name of SHEET_NAMES) {
      const ws = bySheet(name);
      if (!ws) continue;
      const header = findHeaderRow(ws, name, needCategory);
      if (!header) throw new Error(`The "${SHEETS[name].title}" sheet has lost its column names. Download your menu again and copy your changes into it.`);
      file[name] = readRows(ws, name, header.rowNumber, header.map);
    }
    return { file };
  }

  const ws = pickDataSheet(wb);
  if (!ws) throw new Error('The file has no worksheet/data.');
  let found = match ? { rowNumber: match.headerRow, map: match.map } : findHeaderRow(ws, 'items', needCategory, true);
  // Pasted without column names, in the order "Add many" uses: name, price, veg or non-veg, description.
  if (!found && pasted && !needCategory && readCell(PRICE, cellText(ws.getRow(1).getCell(2).value)).value !== undefined) {
    found = { rowNumber: 0, map: { name: 1, price: 2, isVeg: 3, description: 4 } };
  }
  // Not recognised: the fullest of the first rows is the likely header.
  const filledCells = (r: number) => { let n = 0; ws.getRow(r).eachCell((c) => { if (cellText(c.value).trim()) n++; }); return n; };
  const headerRow = found?.rowNumber || Array.from({ length: Math.min(HEADER_ROWS, ws.rowCount) }, (_, i) => i + 1).reduce((best, r) => (filledCells(r) > filledCells(best) ? r : best), 1);
  const headers: FileColumns['headers'] = [];
  ws.getRow(headerRow).eachCell({ includeEmpty: false }, (c, index) => {
    const text = cellText(c.value).trim();
    if (text && headers.length < 60) headers.push({ index, text: text.slice(0, 80) });
  });
  if (!found && headers.length === 0) throw new Error('That file is empty.');
  const map = found?.map ?? matchColumns(LIST_COLS, ws.getRow(headerRow));
  const notRead = {
    columns: found?.rowNumber ? headers.filter((h) => !Object.values(map).includes(h.index)).map((h) => h.text) : [],
    sheets: wb.worksheets.filter((w) => w !== ws && w.state === 'visible' && w.rowCount > 1 && !/^how to/i.test(w.name)).map((w) => w.name),
  };
  const columns = { headerRow, headers, map, notRead };
  // No price, but a column we do not know: it may be the price under another name, so ask.
  const unsurePrice = !match && !('price' in columns.map) && headers.some((h) => !Object.values(columns.map).includes(h.index));
  if (!found || unsurePrice) throw new UnknownColumnsError(columns);
  return { file: splitSizes(readRows(ws, 'items', found.rowNumber, found.map, true)), columns: { ...columns, headerRow: found.rowNumber } };
}

// ── Planning an import ───────────────────────────────────────────────────────

export type ImportMode = 'both' | 'add' | 'update' | 'replace';
export interface ImportOptions {
  mode?: ImportMode;
  /** For 'replace': the categories the file stands for in full. */
  categoryIds?: string[];
  /** A person's file, not our own list of rows. */
  strict?: boolean;
  /** Ask about anything uncertain instead of taking the plain reading. On for a person's file. */
  ask?: boolean;
  /** Question key -> the value of the option the person chose. */
  answers?: Record<string, string>;
  /** Put every dish in this category, whatever the file says. A new one is made only when a dish goes into it. */
  into?: { categoryId: string } | { newCategory: string };
}
/** The chosen category was deleted meanwhile, or never was on this menu. */
export class UnknownCategoryError extends Error {}

/** use, move, id: a category or dish there is. as a new one, or left out. row: which of the rows to use. */
export interface Option { kind: 'use' | 'move' | 'id' | 'row' | 'veg' | 'nonveg' | 'new' | 'skip'; value: string; name?: string; category?: string; row?: number }
export interface Question {
  key: string;
  kind: 'category' | 'dish' | 'id' | 'twice' | 'veg' | 'mark' | 'child';
  /** Rows of the file that wait for the answer. */
  rows: number[];
  /** As typed in the file; empty when the row has no category. */
  name: string;
  category: string;
  options: Option[];
  answer?: string;
}
/** How a row found its dish: by ID, by name in its category, as the only dish of that name, by the person's choice, or not at all. */
export type Why = 'id' | 'name' | 'only' | 'chosen' | 'new';
/** Where rows go: one category, and what happens to the dishes listed for it. `key` changes it, when it is new. */
export interface PlannedCategory { key: string; id: string; toName: string; isNew: boolean; added: number; changed: number; same: number }
export interface RowNote { sheet: SheetName; row?: number; index: number; category: string; name: string; reasons: string[] }
export interface ImportPlan {
  next: Menu;
  entries: Entry[];
  problems: RowNote[];
  /** Good rows that this mode does not use, or that the person left out. */
  left: RowNote[];
  unchanged: { category: string; name: string; row?: number; why?: Why }[];
  /** Dishes switched off because the file does not list them. */
  off: Set<string>;
  /** Uncertain rows, answered or not. A row without an answer changes nothing. */
  questions: Question[];
  /** Position in `items` -> its dish. */
  dishOf: Map<number, string>;
  places: PlannedCategory[];
  /** With `into`: the category name, and whether the file named other categories. */
  into: string | null;
  categoryIgnored: boolean;
  /** Photo websites the browser will refuse to show on Flavrly. */
  photoHosts: string[];
}

/** Spaces at the ends and Windows line ends do not survive a spreadsheet, so they are not a change. */
const plain = (v: Cell) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() || null : v ?? null);
/** Keep in step with img-src in next.config.mjs. */
const photoShows = (url: string) => {
  const { hostname } = new URL(url);
  return hostname === process.env.IMAGE_CDN_HOST || /(^|\.)(flavrly\.in|unsplash\.com|googleusercontent\.com)$/.test(hostname);
};
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => m.set(k, [...(m.get(k) ?? []), v]);

/** A category that rows go to. `id` stays empty until a dish goes into a new one. */
interface Dest { key: string; id?: string; name: string }

export function planImport(menu: Menu, branchId: string, file: MenuFile, { mode = 'both', categoryIds = [], strict = false, ask = strict, answers = {}, into }: ImportOptions = {}): ImportPlan {
  const next = cloneMenu(menu);
  if (into && 'categoryId' in into && !menu.category.has(into.categoryId)) throw new UnknownCategoryError();
  const intoName = !into ? null : 'categoryId' in into ? String(menu.category.get(into.categoryId)!.name) : tidyName(into.newCategory);
  const items = file.items ?? [];
  const plan: ImportPlan = {
    next, entries: [], problems: [], left: [], unchanged: [], off: new Set(), photoHosts: [], questions: [], dishOf: new Map(), places: [], into: intoName,
    categoryIgnored: !!intoName && items.some((r) => r.category && nameKey(r.category) !== nameKey(intoName)),
  };
  const chosen = new Set(into ? ('categoryId' in into ? [into.categoryId] : []) : categoryIds);
  const outside = (...ids: unknown[]) => mode === 'replace' && !ids.some((id) => chosen.has(id as string));

  const photos = new Set([...menu.category.values(), ...menu.item.values()].map((r) => r.imageUrl));
  const slugs = { category: new Set([...menu.category.values()].map((c) => String(c.slug))), item: new Set([...menu.item.values()].map((i) => String(i.slug))) };
  const last = (rows: Iterable<Row>) => { let m = 0; for (const r of rows) m = Math.max(m, Number(r.sortOrder)); return m; };
  let lastCategory = last(menu.category.values());
  const lastItem = new Map<string, number>();
  for (const i of menu.item.values()) lastItem.set(i.categoryId as string, Math.max(lastItem.get(i.categoryId as string) ?? 0, Number(i.sortOrder)));

  /** Adds a question, and gives the answer when it is one of the options (or else allowed). */
  const askFor = (q: Omit<Question, 'answer'>, allowed = (v: string) => q.options.some((o) => o.value === v)): string | undefined => {
    const given = Object.hasOwn(answers, q.key) ? answers[q.key] : undefined;
    const answer = given !== undefined && allowed(given) ? given : undefined;
    plan.questions.push({ ...q, answer });
    return answer;
  };
  const NEW: Option = { kind: 'new', value: 'new' };
  const SKIP: Option = { kind: 'skip', value: 'skip' };
  const rowsOf = (row: SheetRow) => (row.row === undefined ? [] : [row.row]);

  // Which category a name stands for
  const catIds = new Map<string, string[]>();
  for (const c of categoriesOf(menu)) push(catIds, nameKey(c.name), c.id);
  const dests = new Map<string, Dest>();
  const existing = (id: string): Dest => {
    const key = `=${id}`;
    if (!dests.has(key)) dests.set(key, { key, id, name: String(menu.category.get(id)!.name) });
    return dests.get(key)!;
  };
  const named = new Map<string, { to: Dest | 'open' | 'skip'; question?: Question }>();
  /** `below`: for a row without a category, the last category named above it. */
  const place = (typed: unknown, row?: SheetRow, below = ''): Dest | 'open' | 'skip' => {
    const name = tidyName(typed);
    const key = `c:${name ? nameKey(name) : `/${nameKey(below)}`}`;
    const known = named.get(key);
    if (known) {
      if (known.question && row) known.question.rows.push(...rowsOf(row));
      return known.to;
    }
    const same = name ? catIds.get(nameKey(name)) ?? [] : [];
    const fresh = () => { dests.set(key, { key, name }); return dests.get(key)!; };
    let to: Dest | 'open' | 'skip';
    let question: Question | undefined;
    if (same.length === 1 || (!ask && same.length > 0)) to = existing(same.at(-1)!);
    else if (!ask) to = fresh();
    else {
      const likely = same.length > 0 ? same : name ? categoriesOf(menu).filter((c) => alike(c.name, name)).map((c) => c.id) : catIds.get(nameKey(below)) ?? [];
      const alsoNew = same.length > 0 ? [] : [...dests.values()].filter((d) => d.key.startsWith('c:') && (name ? alike(d.name, name) : nameKey(d.name) === nameKey(below)));
      const options: Option[] = [
        ...likely.map((id): Option => ({ kind: 'use', value: id, name: String(menu.category.get(id)!.name) })),
        ...alsoNew.map((d): Option => ({ kind: 'use', value: `as:${d.key}`, name: d.name })),
        ...(name && same.length === 0 ? [NEW] : []), SKIP,
      ];
      const certain = name !== '' && likely.length + alsoNew.length === 0;
      const other = Object.hasOwn(answers, key) && answers[key] !== 'new';
      if (certain && !other) to = fresh();
      else {
        const answer = askFor({ key, kind: 'category', rows: row ? rowsOf(row) : [], name, category: below, options }, (v) => menu.category.has(v) || options.some((o) => o.value === v));
        question = plan.questions.at(-1);
        to = !answer ? 'open' : answer === 'skip' ? 'skip' : answer === 'new' ? fresh() : answer.startsWith('as:') ? dests.get(answer.slice(3))! : existing(answer);
      }
    }
    named.set(key, { to, question });
    return to;
  };
  const addCategory = (dest: Dest, row: SheetRow = {}) => {
    const id = newId();
    next.category.set(id, {
      id, branchId, name: dest.name, slug: uniqueSlug(dest.name, slugs.category), imageUrl: (row.imageUrl as string) ?? null,
      sortOrder: (row.sortOrder as number) ?? ++lastCategory, isActive: (row.isActive as boolean) ?? true, scheduleEnabled: false,
    });
    dest.id = id;
    return id;
  };

  /** Values that would change `cur` (null for a new row), with the reasons they cannot. */
  const check = (sheet: SheetName, row: SheetRow, cur: Row | null, rename: Record<string, string> = {}) => {
    const patch: Record<string, string | number | boolean | null> = {};
    const reasons = [...(row.problems ?? [])];
    for (const col of SHEETS[sheet].cols) {
      const v = row[col.field] as Cell;
      if (col.kind === 'text' && col.field !== 'description' && typeof v === 'string' && /\?{3}/.test(v)) reasons.push(`The letters of ${col.header} were lost when the file was saved. Save it as .xlsx and upload it again`);
      if (col.kind === 'id' || v === undefined) continue;
      const field = rename[col.field] ?? col.field;
      if (field === '') continue;
      const tidy = (x: Cell) => (col.kind === 'text' && col.field !== 'description' ? tidyName(x) || null : plain(x));
      const value = col.kind === 'money' && typeof v === 'number' ? Math.round(v * 100) / 100 : tidy(v);
      if (cur && tidy(cur[field] as Cell) === value) continue;
      if (typeof value === 'number') {
        if (col.kind === 'int' && !Number.isInteger(value)) reasons.push(`${col.header} must be a whole number`);
        else if (value < col.min! && col.min === 0 && col.kind === 'money') reasons.push(`${col.header} cannot be negative`);
        else if (value < col.min! || value > col.max!) reasons.push(`${col.header} must be ${col.min} to ${col.max}`);
      } else if (typeof value === 'string') {
        if (col.kind === 'photo') {
          if (photos.has(value)) { /* one of this menu's own, such as /uploads/… */ } else if (!value.startsWith('https://') || !safeMediaUrl(value) || value.length > 2048) reasons.push(`${col.header} must start with https://`);
          else if (!photoShows(value) && !plan.photoHosts.includes(new URL(value).hostname)) plan.photoHosts.push(new URL(value).hostname);
        } else if (value.length > col.max!) reasons.push(`${col.header} is longer than ${col.max} letters`);
      } else if (value === null && !col.optional) continue;
      patch[field] = value;
    }
    return { patch, reasons };
  };

  /** Rows with an ID first, so that a renamed dish is not mistaken for a new one. */
  const each = (sheet: SheetName, handle: (row: SheetRow, note: (to: 'problems' | 'left', ...reasons: string[]) => void, index: number) => void) => {
    const rows = (file[sheet] ?? []).map((row, index) => ({ row, index }));
    for (const { row, index } of [...rows.filter((r) => r.row.id), ...rows.filter((r) => !r.row.id)]) {
      const name = [row.name, row.size ?? row.group, row.option].filter(Boolean).join(': ');
      handle(row, (to, ...reasons) => plan[to].push({ sheet, row: row.row, index, category: intoName ?? String(row.category ?? ''), name, reasons }), index);
    }
  };
  const NOT_HERE = 'This ID is not on this menu. Empty the ID cell to add it as new';
  const TWICE = 'Listed twice in this file';
  const LEFT_OUT = 'You chose to leave this out';

  // Categories
  const seenCategories = new Set<string>();
  if (!into) each('categories', (row, note) => {
    if (row.id && !menu.category.has(row.id as string)) return note('problems', NOT_HERE);
    const dest = row.id ? existing(row.id as string) : row.category ? place(row.category) : null;
    if (dest === 'open') return;
    if (dest === 'skip') return note('left', LEFT_OUT);
    const id = dest?.id;
    if (id && seenCategories.has(id)) return note('problems', TWICE);
    if (id) seenCategories.add(id);
    if (outside(id)) return note('left', 'Not one of the chosen categories');
    const cur = id ? next.category.get(id)! : null;
    // Matched by the person's choice: the category keeps its own name.
    const own = cur && !row.id && nameKey(cur.name) !== nameKey(row.category);
    const { patch, reasons } = check('categories', own ? { ...row, category: undefined } : row, cur, { category: 'name' });
    if (!cur && !row.category) reasons.push('Missing category');
    if (patch.name !== undefined && (catIds.get(nameKey(patch.name)) ?? []).some((c) => c !== id)) reasons.push(`There is already a category called ${patch.name}`);
    if (reasons.length > 0) return note('problems', ...reasons);
    if (cur ? mode === 'add' : mode === 'update') return note('left', cur ? 'Already on your menu' : 'Not on your menu');
    if (!cur) { seenCategories.add(addCategory(dest!, row)); return; }
    if (patch.name !== undefined && !catIds.get(nameKey(patch.name))?.includes(cur.id)) push(catIds, nameKey(patch.name), cur.id); // the old name still finds it
    setRow(next, 'category', cur.id, patch);
  });

  // Dishes
  const key = (categoryId: unknown, name: unknown) => `${categoryId}::${nameKey(name)}`;
  const byName = new Map<string, string[]>();
  const anywhere = new Map<string, Row[]>();
  for (const r of [...menu.item.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    push(byName, key(r.categoryId, r.name), r.id);
    push(anywhere, nameKey(r.name), r);
  }
  const oldNames = new Map(byName);
  const categoryName = (r: Row) => String(menu.category.get(r.categoryId as string)?.name ?? '');
  const option = (kind: Option['kind'], r: Row): Option => ({ kind, value: r.id, name: String(r.name), category: categoryName(r) });

  /** The dish an ID stands for. When every row goes into one category, an ID from another category only says where the row came from. */
  const ownerOf = (row: SheetRow, dest: Dest | null) => {
    const owner = row.id ? menu.item.get(row.id as string) : undefined;
    return owner && (!into || owner.categoryId === dest?.id) ? owner : undefined;
  };
  // First look at every row: where it goes, and which dishes the file lists for certain.
  const spots = new Map<number, { to: Dest | 'open' | 'skip' | null; same: string[] }>();
  const listed = new Set<string>();
  const agreed = new Set<string>(); // ID and name say the same
  const groups = new Map<string, number[]>();
  let below = '';
  items.forEach((row, i) => {
    if (row.category) below = String(row.category);
    const known = row.id ? menu.item.get(row.id as string) : undefined;
    if (row.id && !known) return;
    const its = known && [menu, next].map((m) => nameKey(m.category.get(known.categoryId as string)?.name));
    let to: Dest | 'open' | 'skip' | null;
    if (into) to = 'categoryId' in into ? existing(into.categoryId) : place(intoName, row);
    else if (known && (!row.category || its!.includes(nameKey(row.category)))) to = existing(known.categoryId as string);
    else if (row.category) to = place(row.category, row);
    else to = null;
    let same: string[] = [];
    if (row.name && to === null) {
      same = (anywhere.get(nameKey(row.name)) ?? []).map((r) => r.id);
      if (same.length === 0 && ask && !row.problems) to = place('', row, below);
    } else if (row.name && to && typeof to === 'object' && to.id) same = byName.get(key(to.id, row.name)) ?? [];
    spots.set(i, { to, same });
    const dest = to && typeof to === 'object' ? to : null;
    const owner = ownerOf(row, dest);
    if (owner) {
      listed.add(owner.id);
      if (!row.name || nameKey(row.name) === nameKey(owner.name)) agreed.add(owner.id);
    } else same.forEach((id) => listed.add(id));
    const which = owner?.id ?? (same.length === 1 ? same[0] : dest && row.name ? key(dest.key, row.name) : undefined);
    if (which) push(groups, which, i);
  });
  // The same dish in several rows
  const dropped = new Map<number, string>();
  if (ask) for (const rows of groups.values()) {
    if (rows.length < 2) continue;
    const differ = ITEM_COLS.filter((c) => c.kind !== 'id' && c.field !== 'category' && new Set(rows.map((i) => (c.field === 'name' ? nameKey(items[i]!.name) : JSON.stringify([items[i]![c.field], items[i]!.raw?.[c.field]])))).size > 1);
    const [first, ...more] = rows as [number, ...number[]];
    if (differ.length === 0) { more.forEach((i) => dropped.set(i, `Same as row ${items[first]!.row ?? first + 1}`)); continue; }
    const tell = (i: number) => differ.map((c) => `${c.header}: ${items[i]!.raw?.[c.field] ?? (show(c.kind, items[i]![c.field] as Cell) || '-')}`).join(', ');
    const answer = askFor({
      key: `t:${first}`, kind: 'twice', rows: rows.flatMap((i) => rowsOf(items[i]!)), name: String(items[first]!.name ?? menu.item.get(items[first]!.id as string)?.name ?? ''), category: String(items[first]!.category ?? ''),
      options: [...rows.map((i): Option => ({ kind: 'row', value: String(i), row: items[i]!.row ?? i + 1, name: tell(i) })), SKIP],
    });
    for (const i of rows) if (String(i) !== answer) dropped.set(i, !answer ? '' : answer === 'skip' ? LEFT_OUT : `You chose row ${items[Number(answer)]!.row ?? Number(answer) + 1}`);
  }

  const seen = new Set<string>(); // listed in the file, even if the row has a problem
  const keepOn = new Set(listed); // for 'replace': also dishes a question is about
  const good = new Map<string, { row?: number; why: Why }>();
  /** What became of a dish row, for its sizes and add-ons: a dish ID, 'open' or 'left'. */
  const became = new Map<string, string>();
  const typedAs = (row: SheetRow) => `${nameKey(row.category)}::${nameKey(row.name)}`;
  const settle = (row: SheetRow, what: string) => { for (const k of [row.id as string | undefined, row.name ? typedAs(row) : undefined]) if (k && (!became.has(k) || what !== 'left')) became.set(k, what); };
  each('items', (row, note, at) => {
    if (row.id && !menu.item.has(row.id as string)) return note('problems', NOT_HERE);
    const leave = (reason: string) => { settle(row, 'left'); note('left', reason); };
    const drop = dropped.get(at);
    if (drop !== undefined) {
      if (drop.startsWith('Same')) return note('left', drop);
      return drop ? leave(drop) : settle(row, 'open');
    }
    const { to, same } = spots.get(at)!;
    if (to === 'open') return settle(row, 'open');
    if (to === 'skip') return leave(LEFT_OUT);
    const owner = ownerOf(row, to);
    let id = owner?.id;
    let why = (owner ? 'id' : 'new') as Why;
    const choose = (kind: 'id' | 'dish', options: Option[]): string | undefined => {
      const answer = askFor({ key: `${kind === 'id' ? 'i' : 'd'}:${at}`, kind, rows: rowsOf(row), name: String(row.name ?? owner?.name ?? ''), category: to?.name ?? '', options: [...options, SKIP] });
      if (!answer || answer === 'skip') options.forEach((o) => keepOn.add(o.value));
      if (answer && answer !== 'new') { id = answer; why = 'chosen'; }
      return answer;
    };
    let answer: string | undefined = 'none';
    if (owner) {
      const others = ask && row.name && nameKey(row.name) !== nameKey(owner.name) ? (anywhere.get(nameKey(row.name)) ?? []).filter((r) => r.id !== owner.id && !agreed.has(r.id)) : [];
      if (others.length > 0) answer = choose('id', [...others.map((r) => option('use', r)), option('id', owner)]);
    } else if (same.length === 1 || (!ask && same.length > 0)) {
      id = same.at(-1);
      why = to ? 'name' : 'only';
    } else if (same.length > 1) answer = choose('dish', same.map((s) => option('use', menu.item.get(s)!)));
    else if (ask && row.name && to) {
      const near = to.id ? [...menu.item.values()].filter((r) => r.categoryId === to.id && !listed.has(r.id) && alike(r.name, row.name)) : [];
      const from = row.id ? [menu.item.get(row.id as string)!] : (anywhere.get(nameKey(row.name)) ?? []).filter((r) => r.categoryId !== to.id && !listed.has(r.id));
      if (near.length + from.length > 0) answer = choose('dish', [...near.map((r) => option('use', r)), ...from.map((r) => option('move', r)), NEW]);
    }
    if (!answer) return settle(row, 'open');
    if (answer === 'skip') return leave(LEFT_OUT);

    const cur = id ? next.item.get(id)! : null;
    if (ask && id && seen.has(id)) return note('problems', TWICE);
    if (id) seen.add(id);
    if (outside(cur?.categoryId, to?.id)) return leave('Not in a chosen category');
    // Chosen by the person although the name differs: the dish keeps its own name.
    const own = cur && why === 'chosen' && answer !== owner?.id;
    const { patch, reasons } = check('items', own ? { ...row, name: undefined } : row, cur, { category: '' });
    if (!cur) {
      if (!to) reasons.push('Missing category');
      if (!row.name) reasons.push('Missing item name');
      if (row.price === undefined && !row.raw?.price) {
        // Its sizes have the prices.
        const size = file.sizes?.find((s) => typeof s.price === 'number' && (s.itemId ? s.itemId === row.id : typedAs(s) === typedAs(row)));
        if (size) patch.price = Math.round((size.price as number) * 100) / 100;
        else reasons.push('Missing price');
      }
    }
    if (to && to.name.length > 120) reasons.push('Category is longer than 120 letters');
    const moved = !!cur && !!to && to.id !== cur.categoryId;
    if (cur && (moved || (patch.name !== undefined && nameKey(patch.name) !== nameKey(cur.name)))) {
      const clash = byName.get(key(moved ? to!.id : cur.categoryId, patch.name ?? cur.name));
      if (clash?.some((c) => c !== id)) reasons.push('Another dish in this category already has this name');
    }
    if (reasons.length > 0) return note('problems', ...reasons);
    if (cur ? mode === 'add' : mode === 'update') return leave(cur ? 'Already on your menu' : into ? 'Not in this category' : 'Not on your menu');
    const dishName = patch.name ?? cur?.name;
    if (!cur && patch.isVeg === undefined && saysNonVeg(dishName, to?.name)) patch.isVeg = false;
    // Only when this import is what makes the name and the mark disagree.
    if (ask && (patch.isVeg ?? cur?.isVeg) === true && (patch.isVeg !== undefined || patch.name !== undefined) && saysNonVeg(dishName)) {
      const mark = askFor({ key: `m:${at}`, kind: 'mark', rows: rowsOf(row), name: String(dishName), category: String(to?.name ?? menu.category.get(cur!.categoryId as string)?.name ?? ''), options: [{ kind: 'nonveg', value: 'nonveg' }, { kind: 'veg', value: 'veg' }, SKIP] });
      if (!mark) return settle(row, 'open');
      if (mark === 'skip') return leave(LEFT_OUT);
      patch.isVeg = mark === 'veg';
    }
    if (!cur && patch.isVeg === undefined && ask) {
      const veg = askFor({ key: `v:${at}`, kind: 'veg', rows: rowsOf(row), name: String(row.name), category: to!.name, options: [{ kind: 'veg', value: 'veg' }, { kind: 'nonveg', value: 'nonveg' }, SKIP] });
      if (!veg) return settle(row, 'open');
      if (veg === 'skip') return leave(LEFT_OUT);
      patch.isVeg = veg === 'veg';
    }

    const target = to ? to.id ?? addCategory(to) : (cur!.categoryId as string);
    const done = (dishId: string) => {
      good.set(dishId, { row: row.row, why });
      plan.dishOf.set(at, dishId);
      settle(row, dishId);
    };
    if (!cur) {
      const fresh: Row = {
        id: newId(), branchId, categoryId: target, name: '', slug: uniqueSlug(String(patch.name), slugs.item), description: null, price: 0,
        isVeg: true, spicyLevel: 0, prepTimeMin: 20, imageUrl: null, isAvailable: true, isPopular: false, isRecommended: false,
        sortOrder: (lastItem.get(target) ?? 0) + 1, ...patch,
      };
      lastItem.set(target, Math.max(lastItem.get(target) ?? 0, Number(fresh.sortOrder)));
      next.item.set(fresh.id, fresh);
      push(byName, key(target, fresh.name), fresh.id);
      seen.add(fresh.id);
      return done(fresh.id);
    }
    const before = key(cur.categoryId, cur.name);
    setRow(next, 'item', cur.id, { ...patch, categoryId: target });
    const after = key(target, next.item.get(cur.id)!.name);
    if (after !== before) {
      byName.set(before, byName.get(before)!.filter((x) => x !== cur.id));
      push(byName, after, cur.id);
    }
    done(cur.id);
  });

  // Sizes, add-on groups and add-on options all hang off a dish.
  const WAIT = 'open';
  const PARENT_LEFT = 'left';
  const findDish = (row: SheetRow): Row | string => {
    if (row.itemId && !menu.item.has(row.itemId as string)) return 'This Item ID is not on this menu';
    if (row.itemId && !into) return next.item.get(row.itemId as string)!;
    const what = became.get(row.itemId as string) ?? became.get(typedAs(row));
    if (what === WAIT || what === PARENT_LEFT) return what;
    if (what) return next.item.get(what)!;
    const categories = into ? ('categoryId' in into ? [into.categoryId] : []) : catIds.get(nameKey(row.category)) ?? [];
    const find = (names: Map<string, string[]>) => categories.flatMap((c) => names.get(key(c, row.name)) ?? []);
    const now = find(byName);
    const found = now.length > 0 ? now : find(oldNames);
    if (found.length > 1) return 'More than one dish has this name here. Use the Item ID to say which one';
    return found.length === 1 ? next.item.get(found[0]!)! : 'Its dish was not found, or has a problem of its own';
  };
  const groupOf = new Map<string, string>(); // dish and typed group name -> group, or 'open'
  const children = (sheet: 'sizes' | 'groups' | 'options', t: Table, nameField: string, parentField: string, findParent: (row: SheetRow) => Row | string, blank: Record<string, string | number | boolean>) => {
    const seenHere = new Set<string>();
    const typedParent = (r: SheetRow) => `${r.itemId ?? ''}::${r.groupId ?? ''}::${typedAs(r)}::${t === 'option' ? nameKey(r.group) : ''}`;
    each(sheet, (row, note, at) => {
      let own = row.id ? menu[t].get(row.id as string) : undefined;
      if (row.id && !own) return note('problems', NOT_HERE);
      const parent = own && !into ? next[t === 'option' ? 'group' : 'item'].get(own[parentField] as string)! : findParent(row);
      if (parent === WAIT) return;
      if (parent === PARENT_LEFT) return note('left', 'Its dish is left out');
      if (typeof parent === 'string') return note('problems', parent);
      if (own?.[parentField] !== parent.id) own = undefined; // its dish was added to another category as well
      const dish = t === 'option' ? next.item.get(parent.menuItemId as string)! : parent;
      if (outside(dish.categoryId, menu.item.get(dish.id)?.categoryId)) return note('left', 'Not in a chosen category');
      const siblings = childrenOf(next, t, parent.id);
      const same = own ? [] : siblings.filter((s) => nameKey(s.name) === nameKey(row[nameField]));
      if (ask && same.length > 1) return note('problems', `This dish has ${same.length} called ${row[nameField]}. Use the ID to say which one`);
      let cur = own ? next[t].get(own.id)! : same[0] ?? null;
      let typed = row;
      const remember = (id: string) => { if (t === 'group') groupOf.set(key(dish.id, row.group), id); };
      if (ask && !cur && row[nameField]) {
        const others = (file[sheet] ?? []).filter((r) => r !== row && (r.id || typedParent(r) === typedParent(row)));
        const near = siblings.filter((s) => menu[t].has(s.id) && alike(s.name, row[nameField]) && !others.some((r) => (r.id ? r.id === s.id : nameKey(r[nameField]) === nameKey(s.name))));
        if (near.length > 0) {
          const answer = askFor({
            key: `${sheet}:${at}`, kind: 'child', rows: rowsOf(row), name: String(row[nameField]), category: String(dish.name),
            options: [...near.map((s): Option => ({ kind: 'use', value: s.id, name: String(s.name) })), NEW, SKIP],
          });
          if (!answer) return remember(WAIT);
          if (answer === 'skip') { remember(PARENT_LEFT); return note('left', LEFT_OUT); }
          if (answer !== 'new') { cur = next[t].get(answer)!; typed = { ...row, [nameField]: undefined }; }
        }
      }
      if (cur && seenHere.has(cur.id)) return note('problems', TWICE);
      if (cur) seenHere.add(cur.id);
      const { patch, reasons } = check(sheet, typed, cur, { category: '', name: '', group: t === 'group' ? 'name' : '', [nameField]: 'name' });
      if (!cur && !row[nameField]) reasons.push(`Missing ${nameField}`);
      if (!cur && t === 'size' && row.price === undefined && !row.raw?.price) reasons.push('Missing price');
      if (patch.name !== undefined && siblings.some((s) => s.id !== cur?.id && nameKey(s.name) === nameKey(patch.name))) reasons.push('This name is already used for this dish');
      const full = { ...blank, ...cur, ...patch } as Row;
      if (t === 'group' && ('minSelect' in patch || 'maxSelect' in patch) && Number(full.minSelect) > Number(full.maxSelect)) reasons.push('Choose At Least is more than Choose At Most');
      if (reasons.length > 0) return note('problems', ...reasons);
      if (cur) remember(cur.id);
      if (cur ? mode === 'add' : mode === 'update') return note('left', cur ? 'Already on your menu' : 'Not on your menu');
      const id = cur?.id ?? newId();
      const sortOrder = cur ? cur.sortOrder : siblings.length > 0 ? last(siblings) + 1 : 0;
      next[t].set(id, { ...full, id, [parentField]: parent.id, sortOrder: patch.sortOrder ?? sortOrder! });
      seenHere.add(id);
      remember(id);
      // One size is chosen first.
      if (t === 'size' && patch.isDefault) for (const s of siblings) if (s.id !== id && s.isDefault) setRow(next, t, s.id, { isDefault: false });
    });
  };
  children('sizes', 'size', 'size', 'menuItemId', findDish, { price: 0, isDefault: false, isAvailable: true });
  children('groups', 'group', 'group', 'menuItemId', findDish, { minSelect: 0, maxSelect: 1, required: false });
  children('options', 'option', 'option', 'modifierGroupId', (row) => {
    if (row.groupId && !menu.group.has(row.groupId as string)) return 'This Group ID is not on this menu';
    if (row.groupId && !into) return next.group.get(row.groupId as string)!;
    const dish = findDish(row);
    if (typeof dish === 'string') return dish;
    const known = groupOf.get(key(dish.id, row.group));
    if (known === WAIT || known === PARENT_LEFT) return known;
    return (known ? next.group.get(known) : childrenOf(next, 'group', dish.id).find((g) => nameKey(g.name) === nameKey(row.group))) ?? 'Its add-on group was not found';
  }, { priceDelta: 0, isDefault: false, isAvailable: true });

  if (mode === 'replace') {
    for (const [id, dish] of menu.item) {
      if (!chosen.has(dish.categoryId as string) || seen.has(id) || keepOn.has(id) || !dish.isAvailable) continue;
      setRow(next, 'item', id, { isAvailable: false });
      plan.off.add(id);
    }
  }
  plan.entries = describeChanges(menu, next).map((e) => ({ ...e, ...good.get(e.id) }));
  const changed = new Set(plan.entries.map((e) => e.id));
  const places = new Map<string, PlannedCategory>();
  for (const [id, how] of good) {
    const dish = next.item.get(id)!;
    const categoryId = dish.categoryId as string;
    const is = !menu.item.has(id) ? 'added' : changed.has(id) ? 'changed' : 'same';
    if (is === 'same') plan.unchanged.push({ category: String(next.category.get(categoryId)?.name ?? ''), name: String(dish.name), ...how });
    if (!places.has(categoryId)) {
      const isNew = !menu.category.has(categoryId);
      const dest = [...dests.values()].find((d) => d.id === categoryId);
      places.set(categoryId, { key: dest?.key ?? '', id: isNew ? '' : categoryId, toName: String(next.category.get(categoryId)?.name ?? ''), isNew, added: 0, changed: 0, same: 0 });
    }
    places.get(categoryId)![is]++;
  }
  plan.places = [...places.values()];
  return plan;
}

const isOpen = (q: Question) => q.answer === undefined;
/** Changes when the import would do anything else than what the person was shown. */
function checkCode(menu: Menu, plan: ImportPlan): string {
  const entries = plan.entries.map((e) => JSON.stringify([menu.item.has(e.id) || menu.category.has(e.id) ? e.id : null, e.type, e.kind, e.category, e.name, e.lines])).sort();
  return createHash('sha256').update(JSON.stringify([entries, plan.questions.map((q) => [q.key, q.answer]), plan.problems.length, plan.left.length])).digest('hex');
}

/** What the preview screen shows. */
export function describeImport(menu: Menu, plan: ImportPlan) {
  const { entries, unchanged, left, problems, photoHosts, questions, places, into, categoryIgnored } = plan;
  return {
    entries, unchanged, left, problems, photoHosts, questions, places, into, categoryIgnored, off: plan.off.size,
    categories: categoriesOf(menu).map((c) => ({ id: c.id, name: String(c.name) })), check: checkCode(menu, plan),
  };
}
export type ImportPreview = ReturnType<typeof describeImport>;
export async function previewImport(branchId: string, rows: MenuRow[] | MenuFile, options: ImportOptions) {
  const menu = await loadMenu(branchId);
  return describeImport(menu, planImport(menu, branchId, Array.isArray(rows) ? { items: rows } : rows, options));
}

export interface ApplyResult {
  created: number;
  updated: number;
  unchanged: number;
  /** Rows left out: a problem, or not wanted in this mode. */
  skipped: number;
  switchedOff: number;
  categoriesCreated: number;
}
/** The import would now do something else than what the person agreed to. */
export class PreviewChangedError extends Error {}
/** Some rows wait for a choice. */
export class OpenQuestionsError extends Error {}

/**
 * Applies the good rows in one transaction, or nothing at all. Sending the same rows twice adds nothing twice:
 * the second time they match what the first one saved. `also` runs in the same transaction.
 */
export async function applyMenuImport(
  branchId: string,
  rows: MenuRow[] | MenuFile,
  { actorId, action = 'import', label = 'Imported a file', agreedOff, check, also, ...options }: ImportOptions & {
    actorId?: string | null; action?: MenuActionName; label?: string; agreedOff?: number; check?: string;
    also?: (tx: Prisma.TransactionClient, plan: Pick<ImportPlan, 'dishOf'>) => Promise<void>;
  } = {},
): Promise<ApplyResult> {
  const file = Array.isArray(rows) ? { items: rows } : rows;
  return menuAction({
    branchIds: [branchId], action, actorId,
    summary: (r) => `${label}: ${r.created} new, ${r.updated} changed${r.switchedOff ? `, ${r.switchedOff} switched off` : ''}`,
  }, async (tx, menus) => {
    const menu = menus.get(branchId)!;
    const plan = planImport(menu, branchId, file, options);
    if ((agreedOff !== undefined && agreedOff !== plan.off.size) || (check !== undefined && check !== checkCode(menu, plan))) throw new PreviewChangedError();
    if (plan.questions.some(isOpen)) throw new OpenQuestionsError();
    await applyChanges(tx, diffMenus(menu, plan.next));
    await also?.(tx, plan);
    const added = (type: Entry['type']) => plan.entries.filter((e) => e.type === type && e.kind === 'new').length;
    const [created, categoriesCreated] = [added('item'), added('category')];
    return {
      created, categoriesCreated, updated: plan.entries.length - created - categoriesCreated - plan.off.size, unchanged: plan.unchanged.length, skipped: plan.problems.length + plan.left.length,
      switchedOff: plan.off.size,
    };
  });
}

// ── Export + templates ───────────────────────────────────────────────────────

const show = (kind: Kind, v: Cell): string | number => {
  if (v === undefined || v === null) return '';
  if (kind === 'veg') return v ? 'Veg' : 'Non-Veg';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return typeof v === 'string' ? guard(v) : v;
};

function addSheet(wb: ExcelJS.Workbook, title: string, cols: Col[], rows: Record<string, unknown>[], reasons?: string[]) {
  const ws = wb.addWorksheet(title);
  ws.columns = [...cols, ...(reasons ? [{ header: 'Reason', width: 60 } as Col] : [])].map((c) => ({ header: c.header, width: c.width ?? 16 }));
  // The names stay in row 1 with nothing above them: this file is uploaded again. The logo is on the help sheet.
  styleHeader(ws.getRow(1));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((row, i) => {
    const raw = row.raw as Record<string, string> | undefined;
    ws.addRow([...cols.map((c) => (raw?.[c.field] !== undefined ? guard(raw[c.field]!) : show(c.kind, row[c.field] as Cell))), ...(reasons ? [guard(reasons[i]!)] : [])]);
  });
  // IDs are for matching, not for reading.
  cols.forEach((c, i) => { if (c.kind === 'id') ws.getColumn(i + 1).font = { size: 8, color: { argb: 'FF9CA3AF' } }; });
  return ws;
}

const HELP = [
  'How to fill this in',
  '',
  'Items has one row per dish. The other sheets are optional.',
  'ID: leave it as it is. It lets you rename a dish or move it to another category. Leave it empty for something new.',
  'An empty cell changes nothing. To empty a description or a photo, type CLEAR.',
  'A new dish needs Category, Item Name, Price, and Veg or Non-Veg. A category that does not exist yet is made for you.',
  'Veg: type Veg or Non-Veg. For dishes with egg, type Non-Veg.',
  'Spicy Level: 0 (none) to 3 (very spicy). Prep Time: 1 to 180 minutes.',
  'Available, Popular, Recommended, Required, Chosen First and Switched On: type Yes or No.',
  'Order: smaller numbers come first.',
  'Photo Link: must start with https://. Flavrly can only show photos kept on Flavrly or Unsplash. For your own photos use Add many photos.',
  'Sizes: the price of a size replaces the price of the dish. Add-on Options: the extra price is added to it.',
  'A size or an add-on for a new dish: leave the ID cells empty and type the same Category and Item Name as in Items.',
  'Deleting a row here does not delete the dish. To stop selling it, type No under Available.',
];
function addHelp(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('How to fill this in');
  addLogo(wb, ws);
  HELP.forEach((line) => ws.addRow([line]));
  ws.getColumn(1).width = 120;
  ws.getRow(2).font = { bold: true, size: 14 };
}

const toBuffer = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());
/** Empty rows per category in a blank workbook. */
const BLANK_ROWS = 25;

export function menuWorkbook(menu: Menu, { categoryIds, blank = false }: { categoryIds?: string[]; blank?: boolean } = {}): Promise<Buffer> {
  const categories = categoriesOf(menu).filter((c) => !categoryIds || categoryIds.includes(c.id));
  const wb = newWorkbook();
  const items = blank ? [] : categories.flatMap((c) => childrenOf(menu, 'item', c.id).map((i) => ({ ...i, category: c.name })));
  const of = <T extends object>(t: Table, extra: (r: Row) => T) => items.flatMap((i) => childrenOf(menu, t, i.id).map((r) => ({ ...r, itemId: i.id, category: i.category, name: (i as unknown as Row).name, ...extra(r) })));
  const groups = of('group', (g) => ({ group: g.name }));
  addSheet(wb, SHEETS.categories.title, SHEETS.categories.cols, categories.map((c) => ({ ...c, category: c.name })));
  addSheet(wb, SHEETS.items.title, ITEM_COLS, blank ? categories.flatMap((c) => Array.from({ length: BLANK_ROWS }, () => ({ category: c.name }))) : items);
  addSheet(wb, SHEETS.sizes.title, SHEETS.sizes.cols, of('size', (s) => ({ size: s.name })));
  addSheet(wb, SHEETS.groups.title, SHEETS.groups.cols, groups);
  addSheet(wb, SHEETS.options.title, SHEETS.options.cols, groups.flatMap((g) => childrenOf(menu, 'option', g.id).map((o) => ({ ...o, groupId: g.id, category: g.category, name: g.name, group: g.group, option: o.name }))));
  addHelp(wb);
  return toBuffer(wb);
}

/** The menu of a branch, all of it or some categories, or the same workbook with empty rows to fill in. */
export const exportMenuWorkbook = async (branchId: string, options?: { categoryIds?: string[]; blank?: boolean }) => menuWorkbook(await loadMenu(branchId), options);

/** Only the rows with a problem, as they were typed, with a Reason column. Uploading it again uses the same matching. */
export function problemWorkbook(plan: ImportPlan, file: MenuFile): Promise<Buffer> {
  const wb = newWorkbook();
  for (const sheet of SHEET_NAMES) {
    const bad = plan.problems.filter((p) => p.sheet === sheet).sort((a, b) => a.index - b.index);
    if (bad.length === 0 && sheet !== 'items') continue;
    addSheet(wb, SHEETS[sheet].title, SHEETS[sheet].cols, bad.map((p) => ({ category: plan.into, ...file[sheet]![p.index]! })), bad.map((p) => p.reasons.join('. ')));
  }
  addHelp(wb);
  return toBuffer(wb);
}

const TEMPLATE_FIELDS = ['category', 'name', 'description', 'price', 'isVeg', 'spicyLevel', 'prepTimeMin', 'isAvailable'];

/** The simple one-sheet template: blank, or filled with the Indian dish list. */
export async function buildTemplateWorkbook(prefill: boolean): Promise<Buffer> {
  const wb = newWorkbook();
  addSheet(wb, 'Menu', ITEM_COLS.filter((c) => TEMPLATE_FIELDS.includes(c.field)), prefill
    ? INDIAN_MENU_CATALOG.map((c) => ({ category: c.category, name: c.name, description: c.description, price: c.basePrice, isVeg: c.isVeg, spicyLevel: 1, prepTimeMin: 20, isAvailable: true }))
    : []);
  addHelp(wb);
  return toBuffer(wb);
}
