import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server/auth', () => ({ auth: vi.fn() }));

import { renderBillHtml } from '@/lib/bill-ticket';
import { browserOf, sameHardware, systemOf } from '@/lib/printer-client';
import { choosePrinter, dueFor, escPos, networkState, packBits, ticketQuery, type PrinterRow } from '@/lib/printers';
import { epsonResult, starProblem } from '@/server/printers';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const row = (o: Partial<PrinterRow> = {}): PrinterRow => ({
  id: 'p', branchId: 'b', name: 'Kitchen', kind: 'USB', paper: '80', kitchen: true, bill: false, kitchenDefault: false, billDefault: false, copies: 1, autoPrint: 'off',
  autoSince: null, deviceId: 'here', deviceName: null, hardware: null, lastSeenAt: null, lastProblem: null, lastTestAt: null, lastTestOk: null, lastJob: null, ...o,
});

describe('which printer an order goes to', () => {
  it('takes the first choice, then this device, and never another device, branch or purpose', () => {
    const net = row({ id: 'net', kind: 'NETWORK', deviceId: null });
    const usb = row({ id: 'usb' });
    const pick = (...p: PrinterRow[]) => choosePrinter(p, 'b', 'kitchen', 'here')?.id;
    expect(pick(net, usb)).toBe('usb');
    expect(pick({ ...net, kitchenDefault: true }, usb)).toBe('net');
    expect(pick(net, { ...usb, deviceId: 'there', kitchenDefault: true })).toBe('net');
    expect(pick({ ...usb, branchId: 'x' }, { ...usb, kitchen: false }, { ...usb, deviceId: null })).toBeUndefined();
    expect(choosePrinter([usb], 'b', 'bill', 'here')).toBeNull();
    expect(choosePrinter([usb], 'b', 'kitchen', null)).toBeNull();
  });

  it('prints by itself only what came after it was turned on, and nothing old', () => {
    const p = row({ autoPrint: 'accept', autoSince: ago(60) });
    const due = (o: object, q = p) => dueFor(q, { status: 'ACCEPTED', placedAt: ago(90), acceptedAt: ago(5), ...o }, NOW);
    expect(due({})).toBe(true);
    expect(due({ status: 'RECEIVED' })).toBe(false);
    expect(due({ acceptedAt: ago(70) })).toBe(false);
    expect(due({}, { ...p, autoPrint: 'new' })).toBe(false); // placed before
    expect(due({ acceptedAt: ago(400) }, { ...p, autoSince: ago(9999) })).toBe(false);
    expect(due({}, { ...p, autoPrint: 'off' })).toBe(false);
  });
});

describe('what the printer gets', () => {
  it('packs dots, black is 1, rows on whole bytes', () => {
    const px = (v: number) => [v, v, v, 255];
    const rgba = Uint8Array.from([...px(0), ...Array(8).fill(px(255)).flat(), ...px(255), ...px(120), ...Array(7).fill(px(255)).flat()]);
    expect([...packBits(rgba, 9, 2)]).toEqual([0x80, 0, 0x40, 0]);
  });

  it('writes ESC/POS in bands and cuts at the end', () => {
    const out = escPos({ width: 384, height: 250, bits: new Uint8Array(48 * 250).fill(7) });
    expect([...out.subarray(0, 10)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 240, 0]);
    const second = 10 + 48 * 240;
    expect([...out.subarray(second, second + 8)]).toEqual([0x1d, 0x76, 0x30, 0, 48, 0, 10, 0]);
    expect([...out.subarray(-7)]).toEqual([0x1b, 0x64, 3, 0x1d, 0x56, 0x42, 0]);
    expect(out.length).toBe(2 + 16 + 48 * 250 + 7);
  });

  it('lets the printer decide paper and copies, and ignores nonsense', () => {
    const q = (s: string) => ticketQuery(new URLSearchParams(s));
    expect(q('')).toEqual({ print: true });
    expect(q('print=0&paper=58&copies=2')).toEqual({ print: false, paper: '58', copies: 2 });
    expect(q('paper=99&copies=500')).toEqual({ print: true });
  });

  it('writes the bill with every amount and escapes names', () => {
    const html = renderBillHtml({
      title: 'Tax invoice', seller: ['GSTIN: X'], lines: [['Food subtotal', 1250], ['Discount', -50]], total: 1200, restaurantName: 'A & <b>', branchName: 'Main', service: 'Pickup', code: 'FL-1', placedAt: new Date(NOW),
      customer: 'Guest', address: null, payment: 'COD · Unpaid', items: [{ name: 'Dal', quantity: 2, amount: 1250 }],
    }, '58', 2, false);
    for (const part of ['A &amp; &lt;b&gt;', '2 × Dal', '₹1,250.00', '-₹50.00', '₹1,200.00', 'max-width:176px', 'aria-label="Flavrly"', 'flavrly.in', 'Main', 'Pickup']) expect(html).toContain(part);
    expect(html.match(/<section class="copy">/g)).toHaveLength(2);
    expect(html).not.toContain('<script');
  });
});

describe('finding the printer again', () => {
  it('tells printers apart by model and serial number', () => {
    const h = { vendorId: 1, productId: 2, serialNumber: 'A' };
    expect(sameHardware({ ...h, label: 'x' }, h)).toBe(true);
    expect(sameHardware({ ...h, serialNumber: 'B' }, h)).toBe(false);
    expect(sameHardware({ bluetooth: true }, {})).toBe(false);
    expect(sameHardware(null, h)).toBe(false);
  });

  it('names the device', () => {
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect([systemOf(ipad, 5), systemOf(ipad, 0), browserOf(ipad)]).toEqual(['iPhone or iPad', 'Mac', 'Safari']);
    const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 Edg/142.0';
    expect([systemOf(edge), browserOf(edge)]).toEqual(['Windows', 'Edge']);
  });

  it('puts the words of the printers in plain English', () => {
    expect(['200%20OK', '211 OK, Paper low', undefined, '410%20Out%20of%20paper', '420+Cover+open', '520 Timeout', '%E0%A4%A'].map(starProblem))
      .toEqual([null, null, null, 'Out of paper', 'Cover is open', 'Printer reports a problem', 'Printer reports a problem']);
    expect(epsonResult('<printjobid>j-1</printjobid><response success="false" code="EPTR_COVER_OPEN"/>')).toEqual({ jobId: 'j-1', problem: 'Cover is open' });
    expect(networkState(row({ kind: 'NETWORK' }), NOW).text).toBe('Not found yet');
    expect(networkState(row({ kind: 'NETWORK', lastSeenAt: ago(5) }), NOW).tone).toBe('bad');
    expect(networkState(row({ kind: 'NETWORK', lastSeenAt: ago(1) }), NOW).tone).toBe('good');
  });
});
