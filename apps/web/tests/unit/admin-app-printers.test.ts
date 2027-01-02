/** Printers in the staff app: same words and rules as the website, and the test ticket of a network printer becomes the right dots. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ gate: null as unknown, rate: { ok: true } as unknown, addJob: vi.fn() }));
vi.mock('@/server/printers', () => ({ usablePrinter: vi.fn(async () => m.gate), addJob: m.addJob }));
vi.mock('@/server/http/rate-limit', () => ({ rateLimit: async () => m.rate }));

import { NextRequest } from 'next/server';
import sharp from 'sharp';
import * as app from '../../../admin-native/lib/printers';
import { GET, POST } from '@/app/api/app/admin/printers/[id]/test/route';
import * as web from '@/lib/printers';
import { testTicketHtml } from '@/lib/test-ticket';

const ctx = { params: Promise.resolve({ id: 'p1' }) };
const post = (body: unknown) => POST(new NextRequest('http://x/', { method: 'POST', body: JSON.stringify(body) }), ctx);
const gate = (over: object = {}, manage = true) => ({ manage, userId: 'u1', restaurantId: 'r1', printer: { id: 'p1', name: 'Kitchen', kind: 'NETWORK', paper: '58', lastSeenAt: new Date(), secretHash: 'never', ...over } });
/** Left half black, right half see-through: see-through must come out white. */
const png = async (width = 384, height = 16) => (await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: { create: { width: width / 2, height, channels: 4, background: '#000' } }, left: 0, top: 0 }]).png().toBuffer()).toString('base64');

beforeEach(() => { m.gate = gate(); m.rate = { ok: true }; m.addJob.mockReset(); });

describe('the test route', () => {
  it('refuses strangers, other restaurants and staff who may only print', async () => {
    for (const status of [401, 404]) {
      m.gate = Response.json({ error: 'no' }, { status });
      expect([(await GET(new Request('http://x/'), ctx)).status, (await post({ png: await png() })).status]).toEqual([status, status]);
    }
    m.gate = gate({}, false);
    expect([(await GET(new Request('http://x/'), ctx)).status, (await post({ png: await png() })).status]).toEqual([403, 403]);
    expect(m.addJob).not.toHaveBeenCalled();
  });
  it('gives the ticket page and nothing of the printer’s record', async () => {
    const r = await GET(new Request('http://x/'), ctx);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const body = await r.json();
    expect(Object.keys(body)).toEqual(['html']);
    expect(body.html).toContain('end of ticket');
  });
  it('turns the picture into dots, black where it was black', async () => {
    const r = await post({ png: await png() });
    expect([r.status, await r.json()]).toEqual([200, { answering: true }]);
    const [id, job] = m.addJob.mock.calls[0]!;
    expect([id, job.title, job.width, job.height]).toEqual(['p1', 'Test', 384, 16]);
    const row = [...Buffer.from(job.bits, 'base64').subarray(0, 48)];
    expect(row).toEqual([...Array(24).fill(255), ...Array(24).fill(0)]);
  });
  it('fits a picture of another width to the paper', async () => {
    await post({ png: await png(768, 32) });
    expect(m.addJob.mock.calls[0]![1]).toMatchObject({ width: 384, height: 16 });
  });
  it('takes no other printer, no broken picture and not too many', async () => {
    expect((await post({ png: 'A'.repeat(40) })).status).toBe(400);
    expect((await post({ png: 'no' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    m.gate = gate({ kind: 'SYSTEM' });
    expect((await post({ png: await png() })).status).toBe(400);
    m.gate = gate();
    m.rate = { ok: false, response: Response.json({}, { status: 429 }) };
    expect((await post({ png: await png() })).status).toBe(429);
    expect(m.addJob).not.toHaveBeenCalled();
  });
});

describe('the printer rules in the app', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const row = (over: object = {}) => ({ id: 'p1', branchId: 'b1', name: 'Kitchen', kind: 'NETWORK', paper: '80', kitchen: true, bill: false, kitchenDefault: false, billDefault: false, copies: 1, autoPrint: 'off', autoSince: null, deviceId: null, deviceName: null, hardware: null, lastSeenAt: new Date(now).toISOString(), lastProblem: null, lastTestAt: null, lastTestOk: null, lastJob: null, ...over }) as web.PrinterRow;
  it('have the website’s limits, and the same state of a network printer', () => {
    expect([app.NAME_MAX, app.DOTS, Object.keys(app.KIND).sort()]).toEqual([web.NAME_MAX, web.DOTS, [...web.PRINTER_KINDS].sort()]);
    for (const p of [row(), row({ lastSeenAt: null }), row({ lastSeenAt: new Date(now - 4 * 60_000).toISOString() }), row({ lastProblem: 'The paper is out' })]) {
      const theirs = web.networkState(p, now);
      expect(app.stateOf(p, 'phone', now)).toEqual({ text: theirs.text, tone: { good: 'success', wait: 'neutral', bad: 'danger' }[theirs.tone] });
    }
  });
  it('a print window printer works only on its own phone, a cable printer on none', () => {
    expect([app.usableHere(row(), 'a'), app.usableHere(row({ kind: 'SYSTEM', deviceId: 'a' }), 'a'), app.usableHere(row({ kind: 'SYSTEM', deviceId: 'b' }), 'a'), app.usableHere(row({ kind: 'USB', deviceId: 'a' }), 'a')]).toEqual([true, true, false, false]);
  });
  it('a printer needs a name and something to print', () => {
    const d = app.newDraft('NETWORK', 'b1');
    expect([app.canSave(d), app.canSave({ ...d, name: ' K ' }), app.canSave({ ...d, name: 'K', kitchen: false })]).toEqual([false, true, false]);
  });
  it('the drawn test has the words of the website’s test, on lines that fit', () => {
    const html = testTicketHtml({ name: 'Kitchen', paper: '58' }, false);
    for (const words of ['Chicken Biryani', 'Nut allergy', 'पनीर टिक्का ₹', 'If you can read this and both edges are complete, the printer is ready.']) {
      expect(html).toContain(words);
      expect(app.testLines('Kitchen', 384).map((l) => l.text).join(' ')).toContain(words);
    }
    for (const l of app.testLines('A very long printer name that does not fit', 384)) expect(l.text.length * l.size * 0.56).toBeLessThanOrEqual(384);
    expect(app.wrap('Kitchenkitchenkitchen', 30, 100).join('')).toBe('Kitchenkitchenkitchen');
  });
});
