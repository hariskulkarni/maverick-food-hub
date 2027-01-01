/** Branded PDF and Excel files: real letters, real numbers, no formulas, and files that can be uploaded again. */
import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
vi.mock('@/server/db', () => ({ prisma: {} }));
import { HEADER_ROW, readableHeader, reportXlsx, xlsxCell } from '@/lib/branded-xlsx';
import { fontRuns, localLogo, renderInvoicePdf, type InvoiceDocument } from '@/server/invoice-pdf';
import { INDIAN_MENU_CATALOG } from '@/server/indian-menu-catalog';
import { buildTemplateWorkbook, parseMenuFile } from '@/server/menu-io';

const invoice = (items: number): InvoiceDocument => ({
  title: 'Tax invoice', seller: ['1 Test Road'], lines: [['Food subtotal', 100]], total: 100,
  restaurantName: 'అమ్మ వంటిల్లు', branchName: 'Main', code: 'FL-1', placedAt: new Date('2026-10-24T19:00:00Z'), orderType: 'Delivery',
  payment: 'COD', paymentState: 'Cash', customer: ['Asha 😀'], address: 'x'.repeat(300),
  items: Array.from({ length: items }, (_, i) => ({ name: `పనీర్ టిక్కా ${i}`, quantity: 1, price: 100, amount: 100 })),
});
const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)!.length;

describe('invoice PDF', () => {
  it('uses the font that has the letters, drops emoji and never prints an unknown letter as another one', () => {
    expect(fontRuns('Dal దాల్ ₹5 दाल', true)).toEqual([
      { font: 'bold', text: 'Dal ' }, { font: 'telugu', text: 'దాల్' }, { font: 'bold', text: ' ₹5 ' }, { font: 'hindi', text: 'दाल' },
    ]);
    expect(fontRuns('Café 😀🇮🇳👍🏽 1\n2').map((r) => r.text).join('')).toBe('Café  1 2');
    expect(fontRuns('தமி')[0]!.text).toMatch(/^\?+$/);
  });

  it('goes on to more pages when it must, and one page when it need not', async () => {
    expect(pages(await renderInvoicePdf(invoice(3)))).toBe(1);
    expect(pages(await renderInvoicePdf(invoice(80)))).toBeGreaterThan(2);
  });

  // The Noto file as published makes pdfkit crash on some of these; ours has the empty anchors filled in (see fonts/OFL.txt).
  it('can print every Telugu letter pair', async () => {
    const letters = Array.from({ length: 0xc39 - 0xc15 + 1 }, (_, i) => String.fromCharCode(0xc15 + i)).filter((c) => /\p{L}/u.test(c));
    const items = letters.map((a) => ({ name: letters.map((b, i) => `${a}్${b}${['ా', 'ి', 'ీ', 'ు', 'ూ', 'ె', 'ై', 'ొ', 'ం'][i % 9]}`).join(' '), quantity: 1, price: 1, amount: 1 }));
    expect(pages(await renderInvoicePdf({ ...invoice(0), items }))).toBeGreaterThan(1);
  }, 60_000); // about 1,300 letter pairs: slow on a busy computer

  it('only takes a restaurant logo that is stored here', async () => {
    for (const url of [null, 'https://example.com/a.png', '/uploads/../../secret.png', '/uploads/none.png']) expect(await localLogo(url), String(url)).toBeNull();
  });
});

describe('branded Excel', () => {
  it('has the logo and head above a frozen, filtered table, with real numbers and dates and no formulas', async () => {
    const buffer = await reportXlsx({
      title: 'Item sales', owner: '=HYPERLINK("x")', period: '1 Dec 2026',
      headers: ['itemId', 'name', 'revenue', 'placedAt'], rows: [['a1', '=1+1', '1250.50', '2026-10-24T19:00:00.000Z'], ['a2', { formula: '1+1' }, 356, null]],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as never);
    const ws = wb.worksheets[0]!;
    expect(wb.creator).toBe('Flavrly');
    expect(ws.getImages()).toHaveLength(1);
    expect([2, 3, 4].map((r) => ws.getRow(r).getCell(1).text).join('|')).toMatch(/^Item sales\|=HYPERLINK\("x"\)\|Period: 1 Dec 2026 .*IST/);
    expect((ws.getRow(HEADER_ROW).values as string[]).slice(1)).toEqual(['Item ID', 'Name', 'Revenue', 'Placed at']);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: HEADER_ROW });
    expect(ws.autoFilter).toBeTruthy();
    const row = ws.getRow(HEADER_ROW + 1);
    expect(ws.getRow(HEADER_ROW + 2).getCell(3)).toMatchObject({ value: 356, numFmt: '#,##0.00' });
    expect(row.getCell(2).value).toBe('=1+1');
    expect(row.getCell(3).value).toBe(1250.5);
    expect(row.getCell(4).value).toEqual(new Date('2026-10-25T00:30:00Z')); // the clock in India
    ws.eachRow((r) => r.eachCell((c) => expect(c.type).not.toBe(ExcelJS.ValueType.Formula)));
  });

  it('leaves codes and phone numbers alone', () => {
    for (const s of ['0091', '+910000000000', 'FL-1', '1.2.3', '2026-99-99']) expect(xlsxCell(s)).toEqual({ value: s });
    expect(['gmv', 'placedAtIst', 'assign_p50_min', 'Order code'].map(readableHeader)).toEqual(['GMV', 'Placed at (IST)', 'Assign P50 min', 'Order code']);
  });
});

it('the branded menu template can still be uploaded', async () => {
  const buffer = await buildTemplateWorkbook(true);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  expect(wb.getWorksheet('Menu')!.getRow(1).getCell(1).text).toBe('Category');
  expect(wb.worksheets.at(-1)!.getImages()).toHaveLength(1);
  const { file } = await parseMenuFile(buffer, 'flavrly-menu-template.xlsx');
  expect(file.items).toHaveLength(INDIAN_MENU_CATALOG.length);
  expect(file.items!.every((i) => !i.problems && i.name && i.price)).toBe(true);
});
