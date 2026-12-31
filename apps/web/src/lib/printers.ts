/** Saved printers: what the browser and the server both need to know. No server or browser imports. */
import { COPIES, PAPERS } from './kitchen-settings';

export const PRINTER_KINDS = ['USB', 'SERIAL', 'NETWORK', 'SYSTEM'] as const;
export type PrinterKind = (typeof PRINTER_KINDS)[number];
export type Paper = (typeof PAPERS)[number];
export const AUTO_PRINT = ['off', 'new', 'accept'] as const;
export type AutoPrint = (typeof AUTO_PRINT)[number];
export type Purpose = 'kitchen' | 'bill';
export const NAME_MAX = 40;
/** Printable dots across at 203 dpi, the resolution of nearly every receipt printer. */
export const DOTS = { '58': 384, '80': 576 } as const;
/** A ticket longer than about 1.5 metres is a mistake. */
export const MAX_DOTS_HIGH = 12_000;

/** How the browser finds a USB, Bluetooth or cable printer again. */
export interface Hardware { vendorId?: number; productId?: number; serialNumber?: string; bluetooth?: boolean; baudRate?: number; label?: string; maker?: string; address?: string }

export interface PrinterRow {
  id: string; branchId: string; name: string; kind: PrinterKind; paper: Paper;
  kitchen: boolean; bill: boolean; kitchenDefault: boolean; billDefault: boolean;
  copies: number; autoPrint: AutoPrint; autoSince: string | null;
  deviceId: string | null; deviceName: string | null; hardware: Hardware | null;
  lastSeenAt: string | null; lastProblem: string | null; lastTestAt: string | null; lastTestOk: boolean | null;
  lastJob: { title: string; status: 'WAITING' | 'SENT' | 'DONE' | 'FAILED'; createdAt: string } | null;
}

/** Whether a screen can use this printer: a network printer from anywhere, the others only on their own device. */
export const reachable = (p: PrinterRow, deviceId: string | null) => p.kind === 'NETWORK' || (!!deviceId && p.deviceId === deviceId);

/** The printer for one order here: the default first, then one on this device, then the oldest. Null: print as the browser always did. */
export function choosePrinter(printers: PrinterRow[], branchId: string, purpose: Purpose, deviceId: string | null): PrinterRow | null {
  const can = printers.filter((p) => p.branchId === branchId && p[purpose] && reachable(p, deviceId));
  return can.find((p) => p[purpose === 'kitchen' ? 'kitchenDefault' : 'billDefault']) ?? can.find((p) => p.kind !== 'NETWORK') ?? can[0] ?? null;
}

/** Printers that print this branch's kitchen tickets by themselves from this screen. */
export const autoPrinters = (printers: PrinterRow[], branchId: string, deviceId: string | null) =>
  printers.filter((p) => p.branchId === branchId && p.kitchen && p.autoPrint !== 'off' && reachable(p, deviceId));

interface AutoOrder { status: string; placedAt: string | Date; acceptedAt?: string | Date | null }
/** PREPARING too: an order can be accepted and started between two updates. */
export const READY_TO_PRINT: Record<'new' | 'accept', string[]> = { new: ['RECEIVED', 'ACCEPTED', 'PREPARING'], accept: ['ACCEPTED', 'PREPARING'] };
/** After a long time off, old orders are not printed any more. */
const AUTO_MAX_AGE_MS = 6 * 3_600_000;

export function dueFor(p: PrinterRow, o: AutoOrder, now: number): boolean {
  if (p.autoPrint === 'off' || !p.autoSince || !READY_TO_PRINT[p.autoPrint].includes(o.status)) return false;
  const at = new Date(p.autoPrint === 'accept' ? o.acceptedAt ?? o.placedAt : o.placedAt).getTime();
  return at > Date.parse(p.autoSince) && at > now - AUTO_MAX_AGE_MS;
}

export type PrinterState = { tone: 'good' | 'wait' | 'bad'; text: string };
const SEEN_MS = 3 * 60_000;
export const networkAnswering = (seen: string | Date | null, now: number) => !!seen && now - new Date(seen).getTime() <= SEEN_MS;
/** The state of a network printer, from its own calls. */
export function networkState(p: PrinterRow, now: number): PrinterState {
  if (!p.lastSeenAt) return { tone: 'wait', text: 'Not found yet' };
  if (!networkAnswering(p.lastSeenAt, now)) return { tone: 'bad', text: 'Not answering' };
  return p.lastProblem ? { tone: 'bad', text: p.lastProblem } : { tone: 'good', text: 'Connected' };
}

/** RGBA pixels to one bit per dot, 1 is black, rows padded to whole bytes. */
export function packBits(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const row = Math.ceil(width / 8);
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    // 170, not 128: thin strokes stay whole on thermal paper.
    if (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]! < 170) out[y * row + (x >> 3)]! |= 0x80 >> (x & 7);
  }
  return out;
}

export interface Raster { width: number; height: number; bits: Uint8Array }

/** ESC/POS for one ticket: reset, the picture in bands small enough for any printer's memory, feed, cut. */
export function escPos({ width, height, bits }: Raster): Uint8Array {
  const row = Math.ceil(width / 8);
  const parts: Uint8Array[] = [Uint8Array.of(0x1b, 0x40)];
  for (let y = 0; y < height; y += 240) {
    const n = Math.min(240, height - y);
    parts.push(Uint8Array.of(0x1d, 0x76, 0x30, 0, row & 255, row >> 8, n & 255, n >> 8), bits.subarray(y * row, (y + n) * row));
  }
  parts.push(Uint8Array.of(0x1b, 0x64, 3, 0x1d, 0x56, 0x42, 0));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
}

/** A saved printer's own paper and copies win over the kitchen settings. `print=0`: the page must not print itself. */
export function ticketQuery(q: URLSearchParams): { print: boolean; paper?: Paper; copies?: (typeof COPIES)[number] } {
  const paper = PAPERS.find((p) => p === q.get('paper'));
  const copies = COPIES.find((c) => String(c) === q.get('copies'));
  return { print: q.get('print') !== '0', ...(paper && { paper }), ...(copies && { copies }) };
}
