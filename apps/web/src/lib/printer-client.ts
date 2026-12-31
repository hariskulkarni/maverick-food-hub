/** Browser side of saved printers: finding them, finding them again, and sending a ticket. */
import { printTicketHtml } from './print-ticket';
import { escPos, type Hardware, type Paper, type PrinterKind, type PrinterRow } from './printers';
import { rasterTicket } from './ticket-raster';

// The parts of WebUSB and Web Serial used here; TypeScript does not ship them.
interface UsbDevice {
  opened: boolean; vendorId: number; productId: number; serialNumber?: string; productName?: string; manufacturerName?: string;
  configuration: UsbConfiguration | null; configurations: UsbConfiguration[];
  open(): Promise<void>; close(): Promise<void>; selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>; selectAlternateInterface(n: number, alt: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status: string }>;
}
interface UsbConfiguration {
  configurationValue: number;
  interfaces: { interfaceNumber: number; alternates: { alternateSetting: number; interfaceClass: number; endpoints: { endpointNumber: number; direction: string; type: string }[] }[] }[];
}
interface SerialPort {
  connected?: boolean; writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: string | number };
  open(o: { baudRate: number; bufferSize?: number }): Promise<void>; close(): Promise<void>;
}
interface Bus<D, O> extends EventTarget { getDevices?(): Promise<D[]>; getPorts?(): Promise<D[]>; requestDevice?(o: O): Promise<D>; requestPort?(): Promise<D> }
const usb = () => (navigator as { usb?: Bus<UsbDevice, { filters: { classCode: number }[] }> }).usb;
const serial = () => (navigator as { serial?: Bus<SerialPort, never> }).serial;

export const canUse = (kind: PrinterKind) => (kind === 'USB' ? !!usb() : kind === 'SERIAL' ? !!serial() : true);

const DEVICE_KEY = 'flavrly-device-id';
/** A random name for this browser: a USB or Bluetooth printer belongs to the one it is connected to. Null when storage is off. */
export function thisDevice(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) localStorage.setItem(DEVICE_KEY, (id = crypto.randomUUID()));
    return id;
  } catch { return null; }
}
export type System = 'iPhone or iPad' | 'Android' | 'Windows' | 'Mac' | 'Chromebook' | 'Linux';
export function systemOf(ua: string, touchPoints = 0): System {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iPhone or iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'Chromebook';
  return /Macintosh/.test(ua) ? 'Mac' : 'Linux';
}
export function browserOf(ua: string): string {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/Chrome|CriOS/.test(ua)) return 'Chrome';
  return /Safari/.test(ua) ? 'Safari' : 'Browser';
}
export const thisSystem = () => systemOf(navigator.userAgent, navigator.maxTouchPoints);
export const thisDeviceName = () => `${browserOf(navigator.userAgent)} on ${thisSystem()}`;

/** A problem in words for the person at the printer. */
export class PrinterError extends Error {}

const usbHardware = (d: UsbDevice): Hardware => ({
  vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber || undefined,
  label: [d.manufacturerName, d.productName].filter(Boolean).join(' ').trim().slice(0, 120) || undefined,
});
const serialHardware = (p: SerialPort): Hardware => {
  const i = p.getInfo();
  return { vendorId: i.usbVendorId, productId: i.usbProductId, ...(i.bluetoothServiceClassId !== undefined ? { bluetooth: true } : {}) };
};
export const sameHardware = (a: Hardware | null, b: Hardware) =>
  !!a && a.vendorId === b.vendorId && a.productId === b.productId && (a.serialNumber || undefined) === (b.serialNumber || undefined) && !!a.bluetooth === !!b.bluetooth;

/** Opens the browser's own list of connected printers. Null when the person closed it. */
export async function pickPrinter(kind: 'USB' | 'SERIAL'): Promise<Hardware | null> {
  try {
    return kind === 'USB'
      ? usbHardware(await usb()!.requestDevice!({ filters: [{ classCode: 7 }] }))
      : serialHardware(await serial()!.requestPort!());
  } catch (e) {
    if ((e as DOMException).name === 'NotFoundError') return null;
    throw new PrinterError('This browser did not open its list of printers. Allow USB and serial devices for this site in the browser settings, then try again.');
  }
}

async function findUsb(h: Hardware | null) { return (await usb()?.getDevices?.())?.find((d) => sameHardware(h, usbHardware(d))); }
async function findSerial(h: Hardware | null) { return (await serial()?.getPorts?.())?.find((p) => sameHardware(h, serialHardware(p)) && p.connected !== false); }
/** Whether this browser sees the printer now, without asking anybody. */
export const isConnected = async (p: PrinterRow) => !!(await (p.kind === 'USB' ? findUsb(p.hardware) : findSerial(p.hardware)).catch(() => undefined));
/** Calls back when a USB or serial device is plugged in or out. */
export function onPlugged(run: () => void): () => void {
  const buses = [usb(), serial()];
  for (const b of buses) for (const e of ['connect', 'disconnect']) b?.addEventListener(e, run);
  return () => { for (const b of buses) for (const e of ['connect', 'disconnect']) b?.removeEventListener(e, run); };
}

const STUCK = 'The printer did not take the ticket. Check that it is on, has paper and its cover is closed.';
/** Stops waiting for a printer that is off or out of paper. */
async function within<T>(ms: number, work: Promise<T>, stop: () => unknown): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new PrinterError(STUCK)); void stop(); }, ms); });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); work.catch(() => {}); }
}

async function sendUsb(h: Hardware | null, data: Uint8Array) {
  const d = await findUsb(h);
  if (!d) throw new PrinterError('The printer is not connected. Check its cable and that it is on.');
  try {
    await d.open();
    if (!d.configuration) await d.selectConfiguration(d.configurations[0]!.configurationValue);
    const target = d.configuration!.interfaces.flatMap((i) => i.alternates.map((a) => ({ i, a, out: a.interfaceClass === 7 ? a.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk') : undefined }))).find((t) => t.out);
    if (!target) throw new PrinterError('This USB device is not a receipt printer.');
    await d.claimInterface(target.i.interfaceNumber);
    if (target.a.alternateSetting) await d.selectAlternateInterface(target.i.interfaceNumber, target.a.alternateSetting);
    for (let at = 0; at < data.length; at += 16_384) {
      const r = await within(20_000, d.transferOut(target.out!.endpointNumber, data.slice(at, at + 16_384)), () => d.close());
      if (r.status !== 'ok') throw new PrinterError(STUCK);
    }
  } catch (e) {
    if (e instanceof PrinterError) throw e;
    if ((e as DOMException).name === 'SecurityError' || (e as DOMException).name === 'NetworkError') {
      throw new PrinterError(thisSystem() === 'Windows'
        ? 'Windows is holding this printer for itself. Add it again as “AirPrint or a printer this device knows”.'
        : 'Another program is using this printer. Close it, or unplug the printer and plug it in again.');
    }
    throw new PrinterError(STUCK);
  } finally {
    if (d.opened) await d.close().catch(() => {});
  }
}

async function sendSerial(h: Hardware | null, data: Uint8Array) {
  const port = await findSerial(h);
  if (!port) throw new PrinterError(h?.bluetooth ? 'The Bluetooth printer is not connected. Turn it on, close to this device.' : 'The printer is not connected. Check its cable and that it is on.');
  const baudRate = h?.baudRate ?? 9600;
  try { await within(20_000, port.open({ baudRate, bufferSize: 4096 }), () => port.close().catch(() => {})); } catch (e) {
    throw e instanceof PrinterError ? e : new PrinterError('The printer did not answer. Turn it off and on, and close other programs that use it.');
  }
  const writer = port.writable!.getWriter();
  try {
    // Ten bits per byte on the wire, twice over for slow printers.
    await within(20_000 + (data.length * 20_000) / baudRate, (async () => { await writer.write(data); await writer.close(); })(), () => writer.abort().catch(() => {}));
  } catch { throw new PrinterError(STUCK); } finally {
    writer.releaseLock();
    await port.close().catch(() => {});
  }
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32_768) s += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(s);
}
const post = (path: string, body: unknown) => fetch(`/api/admin/printers/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Tells the server how a print went, for the printer's page. Never in the way of printing. */
export const report = (p: PrinterRow, ok: boolean, more: { test?: boolean; problem?: string } = {}) => post(`${p.id}/result`, { ok, ...more }).catch(() => null);

/** One ticket at a time per printer, across all tabs of this browser. */
const inTurn = <T,>(id: string, run: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(`printer-${id}`, run) as Promise<T> : run());

export interface Ticket { title: string; /** The page for this printer; `self`: it prints itself in the print window. */ html(self: boolean): string | Promise<string>; /** Set when printed by itself, so two screens print an order once. */ autoOrder?: string }

/** Prints on a saved printer, or throws a PrinterError that says what to do. */
export async function printOn(p: PrinterRow, t: Ticket): Promise<void> {
  if (p.kind === 'SYSTEM') { printTicketHtml(await t.html(true)); return; }
  const rasters = await rasterTicket(await t.html(false), p.paper as Exclude<Paper, 'A4'>);
  if (p.kind !== 'NETWORK') {
    try {
      await inTurn(p.id, async () => { for (const r of rasters) await (p.kind === 'USB' ? sendUsb : sendSerial)(p.hardware, escPos(r)); });
      void report(p, true);
    } catch (e) {
      void report(p, false, { problem: (e as Error).message.slice(0, 200) });
      throw e;
    }
    return;
  }
  for (const [n, r] of rasters.entries()) {
    const res = await post(`${p.id}/jobs`, { title: t.title.slice(0, 60), width: r.width, height: r.height, bits: base64(r.bits), ...(t.autoOrder ? { autoOrder: `${t.autoOrder}#${n}` } : {}) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) throw new PrinterError(typeof data?.error === 'string' ? data.error : 'No connection. Check the internet and try again.');
    if (n === rasters.length - 1 && !data.answering) throw new PrinterError('The printer is not answering. Check its power and internet. It prints this ticket if it comes back within 30 minutes.');
  }
}
