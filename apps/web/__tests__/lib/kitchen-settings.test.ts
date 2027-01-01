/**
 * Kitchen & KOT settings: safe defaults, the ticket renderer, and the promise that
 * nothing changes until someone opens the tab.
 */
import { describe, expect, it } from 'vitest';
import { kitchenSettingsOf, kitchenSettingsProblem, orderAge, parseKitchenSettings, type TicketSettings } from '@/lib/kitchen-settings';
import { combineItems, renderKotHtml, type KotTicket } from '@/lib/kot-ticket';
import { parseStorefrontConfig } from '@/server/storefront-cms';

const D = parseKitchenSettings(null);
const T: KotTicket = {
  code: 'FL-1', status: 'ACCEPTED', placedAt: new Date('2026-10-24T19:00:00Z'), scheduledFor: new Date('2026-10-25T14:00:00Z'),
  restaurantName: 'Test Kitchen', branchName: 'Main & Co', fulfillmentType: 'DINE_IN', tableName: 'T4',
  customerName: 'Asha', customerPhone: 'PHONE', payment: 'Paid online', customerNotes: 'No nuts <please>',
  items: [
    { quantity: 2, name: 'Biryani', selectedVariantName: 'Full', modifiersSummary: 'Extra raita', notes: 'less spicy' },
    { quantity: 2, name: 'Family Combo', parts: [{ name: 'Coke', quantity: 2 }] },
    { quantity: 1, name: 'Gulab Jamun', isFreebie: true },
  ],
};
const html = (s: Partial<TicketSettings> = {}, t: Partial<KotTicket> = {}) => renderKotHtml({ ...T, ...t }, { ...D.ticket, ...s });

// What the KOT route printed before these settings existed, and still prints with the logo off.
// Do not update it to make a test pass.
const BEFORE = `<!doctype html>
<html><head><meta charset="utf-8"><title>KOT FL-1</title>
<style>
  body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;max-width:300px;margin:8px auto;padding:8px;color:#000}
  h1{font-size:16px;text-align:center;margin:0 0 8px}
  .meta{font-size:12px;text-align:center;color:#444}
  table{width:100%;border-collapse:collapse;margin-top:8px;font-size:14px}
  td{padding:4px 0;vertical-align:top;border-bottom:1px dashed #ccc}
  td:first-child{width:30px;font-weight:700}
  .opt{font-size:13px;font-weight:700}
  .sub{font-size:12px;color:#333;padding-left:8px}
  .note{font-size:12px;color:#000;font-style:italic}
  .svc{font-size:14px;text-align:center;font-weight:700;margin-top:4px}
  .footer{font-size:11px;text-align:center;margin-top:12px;color:#777}
  @media print{ body{margin:0} }
</style><script src="/kot-print.js"></script></head>
<body>
  <h1>KOT</h1>
  <div class="svc">Test Kitchen</div>
  <div class="meta">Main &amp; Co</div>
  <div class="meta">FL-1 · 25 Oct 2026, 12:30 am</div>
  <div class="svc">Dine-in · Table T4 · Scheduled 25 Oct, 7:30 pm</div>
  <table><tr><td>2</td><td>Biryani<div class="opt">Full · Extra raita</div><div class="note">Note: less spicy</div></td></tr><tr><td>2</td><td>Family Combo<div class="sub">↳ Coke ×4</div></td></tr><tr><td>1</td><td>Gulab Jamun <strong>[FREE GIFT]</strong></td></tr></table>
  <p style="font-size:12px;margin-top:8px"><strong>Notes:</strong> No nuts &lt;please&gt;</p>
  <div class="footer">— end of ticket —</div>
</body></html>`;

it('the ticket of a phone order says so', () => {
  expect(html({}, { source: 'PHONE' })).toMatch(/svc[^<]*>Phone/);
  expect(html({}, { source: 'ONLINE' })).not.toContain('Phone');
});

describe('kitchen settings', () => {
  it('missing or broken values become the standard ones and never silence a new order', () => {
    for (const bad of [undefined, null, 'x', 7, [], { sounds: null, screen: 'x', ticket: 3 }, {
      sounds: { volume: 'loud', newOrder: { on: 'no', tone: 'x.mp3', repeat: 0 }, cancelled: { on: 1 } },
      screen: { textSize: 'XXL', columns: 9, yellowMin: 20, redMin: 5 },
      ticket: { paper: '57', copies: 50, show: { restaurant: 'false' }, header: { a: 1 } },
    }]) expect(parseKitchenSettings(bad)).toEqual(D);
    expect(parseKitchenSettings({ sounds: { volume: 0 } }).sounds.volume).toBe(10);
    expect(parseKitchenSettings({ sounds: { volume: NaN } }).sounds.volume).toBe(100);
    expect(D.sounds.newOrder).toEqual({ on: true, tone: 'classic', repeat: 3 });
  });

  it('keeps valid values, drops unknown keys and does not change when saved again', () => {
    const s = parseKitchenSettings({
      evil: 1, sounds: { volume: 40, newOrder: { on: false, tone: 'bell', repeat: 'once' } },
      screen: { columns: 5, ageColours: true, yellowMin: 4, redMin: 9 },
      ticket: { copies: 3, header: `  Hot\n line ${'x'.repeat(90)}`, show: { payment: true, evil: true } },
    });
    expect(s).not.toHaveProperty('evil');
    expect(s.ticket.show).not.toHaveProperty('evil');
    expect(s.sounds).toMatchObject({ volume: 40, newOrder: { on: false, tone: 'bell', repeat: 'once' } });
    expect(s.screen).toMatchObject({ columns: 5, yellowMin: 4, redMin: 9 });
    expect(s.ticket.header).toMatch(/^Hot line x+$/);
    expect(s.ticket.header).toHaveLength(60);
    expect(parseKitchenSettings(s)).toEqual(s);
    expect(kitchenSettingsOf({ hero: {}, kitchen: s })).toEqual(s);
  });

  it('refuses an empty body and a red time that is not after the yellow one', () => {
    expect(kitchenSettingsProblem(undefined)).toBeTruthy();
    expect(kitchenSettingsProblem([])).toBeTruthy();
    expect(kitchenSettingsProblem({ screen: { yellowMin: 10, redMin: 10 } })).toMatch(/longer/);
    expect(kitchenSettingsProblem({ screen: { yellowMin: 180, redMin: 200 } })).toMatch(/between/);
    expect(kitchenSettingsProblem(D)).toBeNull();
  });

  it('the public storefront config never carries them', () => {
    expect(parseStorefrontConfig({ kitchen: D })).not.toHaveProperty('kitchen');
  });

  it('cards turn red as before, or yellow then red at the chosen minutes', () => {
    const age = (status: string, m: number, s = D.screen) => orderAge({ status }, m, s);
    expect([age('RECEIVED', 5), age('RECEIVED', 6), age('PREPARING', 25), age('ACCEPTED', 26), age('READY', 99)]).toEqual(['ok', 'red', 'ok', 'red', 'ok']);
    const own = { ...D.screen, ageColours: true };
    expect([age('RECEIVED', 9, own), age('RECEIVED', 10, own), age('PREPARING', 15, own), age('READY', 99, own)]).toEqual(['ok', 'yellow', 'red', 'ok']);
  });
});

describe('kitchen ticket', () => {
  it('with the logo off is exactly the ticket from before', () => {
    expect(html({ show: { ...D.ticket.show, logo: false } })).toBe(BEFORE);
  });

  it('has a pure black Flavrly logo beside the title on every copy, also for settings saved before the logo existed', () => {
    const old = parseKitchenSettings({ ticket: { copies: 2, show: { branch: false } } }).ticket;
    expect(old.show).toMatchObject({ logo: true, branch: false });
    const out = html(old);
    expect(out.match(/<div class="top"><svg [^>]*aria-label="Flavrly"/g)).toHaveLength(2);
    expect(out.match(/<svg[^]*?<\/svg>/)![0]).not.toMatch(/fill="|stroke|opacity|gradient/);
    expect(out).toContain('flavrly.in');
    expect(parseKitchenSettings({ ticket: { show: { logo: false } } }).ticket.show.logo).toBe(false);
  });

  it('hides the fields that are off, but never the order number, dishes, options or notes on a dish', () => {
    const hidden = Object.fromEntries(Object.keys(D.ticket.show).map((k) => [k, false])) as TicketSettings['show'];
    const none = html({ show: hidden });
    for (const gone of ['Test Kitchen', 'Main &amp; Co', 'Dine-in', 'Table T4', 'Scheduled', '12:30', 'Asha', 'PHONE', 'Paid online', 'No nuts']) expect(none).not.toContain(gone);
    for (const kept of ['FL-1', 'Biryani', 'Full · Extra raita', 'Note: less spicy', '↳ Coke ×4', '[FREE GIFT]']) expect(none).toContain(kept);
    expect(html({ show: { ...D.ticket.show, customerName: true, customerPhone: true, payment: true } })).toMatch(/Asha · PHONE[^]*Paid online/);
  });

  it('escapes every text a person can type', () => {
    const x = '<img src=x onerror=alert(1)>"&';
    const out = html(
      { header: x, footer: x, show: { ...D.ticket.show, customerName: true, customerPhone: true, payment: true } },
      {
        code: x, restaurantName: x, branchName: x, tableName: x, customerName: x, customerPhone: x, payment: x, customerNotes: x, fulfillmentType: x,
        items: [{ quantity: 1, name: x, selectedVariantName: x, modifiersSummary: x, notes: x, parts: [{ name: x, quantity: 1 }] }],
      },
    );
    expect(out).not.toContain('<img');
    expect(out.split('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;')).toHaveLength(1 + 17); // the order number is there twice
  });

  it('adds up only dishes made exactly the same way', () => {
    const b = { name: 'Biryani', quantity: 1, selectedVariantName: 'Full', notes: 'Nut allergy' };
    const out = combineItems([
      b, { ...b, quantity: 2, notes: ' Nut allergy ' }, { ...b, notes: null }, { ...b, selectedVariantName: 'Half' }, { ...b, isFreebie: true },
      { name: 'Combo', quantity: 1, parts: [{ name: 'Coke', quantity: 1 }] }, { name: 'Combo', quantity: 1, parts: [{ name: 'Tea', quantity: 1 }] },
    ]);
    expect(out.map((i) => i.quantity)).toEqual([3, 1, 1, 1, 1, 1]);
    expect(b.quantity).toBe(1);
  });

  it('sorts by menu category with combos last', () => {
    const mains = { name: 'Mains', sortOrder: 2 };
    const items = [
      { name: 'Combo', quantity: 1 }, { name: 'Curry', quantity: 1, category: mains },
      { name: 'Tikka', quantity: 1, category: { name: 'Starters', sortOrder: 1 } }, { name: 'Dal', quantity: 1, category: mains },
    ];
    const names = (itemOrder: TicketSettings['itemOrder']) => [...html({ itemOrder }, { items }).matchAll(/<\/td><td>(\w+)/g)].map((m) => m[1]);
    expect(names('ordered')).toEqual(['Combo', 'Curry', 'Tikka', 'Dal']);
    expect(names('category')).toEqual(['Tikka', 'Curry', 'Dal', 'Combo']);
  });

  it('prints copies as numbered pages, marks a cancelled order, and leaves the print script out of a preview', () => {
    const three = html({ copies: 3 });
    expect(three.match(/<section class="copy">/g)).toHaveLength(3);
    expect(three).toContain('Copy 3 of 3');
    expect(html({}, { status: 'CANCELLED_BY_CUSTOMER' })).toContain('<div class="void">CANCELLED</div>');
    expect(html()).not.toContain('CANCELLED');
    expect(renderKotHtml(T, D.ticket, { print: false })).not.toContain('<script');
  });

  it('paper, text size and option style change the style sheet', () => {
    expect(html({ paper: '58' })).toContain('max-width:176px');
    expect(html({ paper: 'A4' })).toContain('size:A4');
    expect(html({ textSize: 'L' })).toContain('margin-top:8px;font-size:18.2px}');
    expect(html({ modifiers: 'boxed' })).toContain('border:2px solid #000');
  });
});
