/** Saved printers: the words and rules of the website's printers page (apps/web: lib/printers.ts, components/printers). Pure: tests/unit/admin-app-printers.test.ts runs it. */
export type Kind = 'USB' | 'SERIAL' | 'NETWORK' | 'SYSTEM';
export type Paper = '58' | '80' | 'A4';
export type AutoPrint = 'off' | 'new' | 'accept';
export const NAME_MAX = 40;
export const DOTS = { '58': 384, '80': 576 } as const;

export interface Printer {
  id: string; branchId: string; name: string; kind: Kind; paper: Paper; kitchen: boolean; bill: boolean; kitchenDefault: boolean; billDefault: boolean; copies: number; autoPrint: AutoPrint;
  deviceId: string | null; deviceName: string | null; hardware: { maker?: string; address?: string } | null;
  lastSeenAt: string | null; lastProblem: string | null; lastTestAt: string | null; lastTestOk: boolean | null;
  lastJob: { title: string; status: 'WAITING' | 'SENT' | 'DONE' | 'FAILED'; createdAt: string } | null;
}
export interface PrinterList { branches: { id: string; name: string }[]; printers: Printer[] }

export const KIND: Record<Kind, { title: string; short: string }> = {
  USB: { title: 'Receipt printer on a USB cable', short: 'USB' }, SERIAL: { title: 'Bluetooth or serial-cable receipt printer', short: 'Bluetooth or serial' },
  NETWORK: { title: 'Network receipt printer (Star or Epson)', short: 'Network' }, SYSTEM: { title: 'A printer this phone knows', short: 'Print window' },
};
export const PAPER: Record<Paper, string> = { '58': '58 mm roll', '80': '80 mm roll', A4: 'A4 sheet' };
export const JOB = { WAITING: 'waiting', SENT: 'printing', DONE: 'printed', FAILED: 'not printed' };

/** This phone opens the print window and reaches network printers; a cable or Bluetooth printer belongs to a browser. */
export const usableHere = (p: Printer, phone: string) => p.kind === 'NETWORK' || (p.kind === 'SYSTEM' && p.deviceId === phone);

const SEEN_MS = 3 * 60_000;
export function stateOf(p: Printer, phone: string, now: number): { tone: 'success' | 'neutral' | 'danger'; text: string } {
  if (p.kind !== 'NETWORK') return p.kind === 'SYSTEM' && p.deviceId === phone ? { tone: 'success', text: 'Opens the print window on this phone' } : { tone: 'neutral', text: `Connected to another device: ${p.deviceName ?? 'unknown'}` };
  if (!p.lastSeenAt) return { tone: 'neutral', text: 'Not found yet' };
  if (now - Date.parse(p.lastSeenAt) > SEEN_MS) return { tone: 'danger', text: 'Not answering' };
  return p.lastProblem ? { tone: 'danger', text: p.lastProblem } : { tone: 'success', text: 'Connected' };
}

export type Draft = Pick<Printer, 'branchId' | 'name' | 'paper' | 'kitchen' | 'bill' | 'kitchenDefault' | 'billDefault' | 'copies' | 'autoPrint'>;
export const newDraft = (kind: Kind, branchId: string): Draft => ({ branchId, name: '', paper: kind === 'SYSTEM' ? 'A4' : '80', kitchen: true, bill: false, kitchenDefault: false, billDefault: false, copies: 1, autoPrint: 'off' });
export const canSave = (d: Draft) => !!d.name.trim() && (d.kitchen || d.bill);

// ── The test ticket, drawn by the phone ─────────────────────────────────────
export interface Line { text: string; size: number; bold?: boolean; center?: boolean }
/** Breaks between words so that each line fits; 0.56 of the size is the width of a usual letter. */
export function wrap(text: string, size: number, width: number): string[] {
  const max = Math.max(4, Math.floor(width / (size * 0.56)));
  return text.split(/\s+/).reduce<string[]>((lines, word) => {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else for (let i = 0; i < word.length; i += max) lines.push(word.slice(i, i + max));
    return lines;
  }, []);
}
/** The things that go wrong first: the rupee sign, another alphabet, long lines. The same words as the website's test. */
export function testLines(name: string, width: number): Line[] {
  const all: Line[] = [
    { text: 'KOT', size: 34, bold: true, center: true }, { text: 'TEST ORDER', size: 42, bold: true, center: true }, { text: name, size: 30, bold: true, center: true }, { text: 'Test ticket, not an order', size: 24, center: true },
    { text: '1  Chicken Biryani', size: 30, bold: true }, { text: 'Full, Extra raita, No onion', size: 26, bold: true }, { text: 'Note: Nut allergy', size: 24 }, { text: '2  पनीर टिक्का ₹', size: 30, bold: true },
    { text: 'If you can read this and both edges are complete, the printer is ready.', size: 24 }, { text: 'end of ticket', size: 22, center: true },
  ];
  return all.flatMap((l) => wrap(l.text, l.size, width - 32).map((text) => ({ ...l, text })));
}
