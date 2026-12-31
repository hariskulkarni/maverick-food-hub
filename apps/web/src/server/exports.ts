import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { prisma } from './db';
import { clampTwo } from '@/lib/utils';
import { formatIst } from '@/lib/ist';
import { itemLabel } from '@/lib/kot';
import { staffCustomerName } from '@/lib/phone-order';
import { renderBillHtml } from '@/lib/bill-ticket';
import type { Paper } from '@/lib/printers';
import { csvLine } from './reports/csv';
import { PG_PAYMENT_MODE, PG_PAYMENT_MODE_LABEL, paymentModeOf } from './payment-mode-label';
import { PAYMENT_STATE_LABEL, moneyNeverArrived, orderPaymentState } from '@/lib/checkout-helpers';

/** Rows fetched per round-trip when exporting orders (keeps memory flat). */
export const EXPORT_BATCH = 1000;
/** XLSX is built in memory, so it is capped; CSV streams without a cap. */
export const XLSX_MAX_ROWS = 50_000;

const sourceLabel = (o: { source: string }) => (o.source === 'PHONE' ? 'Phone' : 'Online');

export interface ExportRange { from: Date; to: Date }

const EXPORT_SELECT = {
  id: true,
  code: true,
  placedAt: true,
  status: true,
  total: true,
  paymentMethod: true,
  source: true,
  phoneOrder: { select: { callerName: true } },
  customer: { select: { name: true, phone: true } },
  // Flavrly PG orders are labelled FLAVRLY_PG_DIRECT_UPI, not RAZORPAY/PHONEPE.
  payments: { select: { providerName: true, status: true, method: true } },
} as const;

/** Keyset-paginated walk over the scoped orders, newest first, EXPORT_BATCH at a time. */
async function* orderBatches<T extends Record<string, unknown>>(branchIds: string[], range: ExportRange, select: T) {
  let cursor: string | undefined;
  for (;;) {
    const batch = await prisma.order.findMany({
      where: { branchId: { in: branchIds }, placedAt: { gte: range.from, lte: range.to } },
      select: { ...select, id: true },
      orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      take: EXPORT_BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (batch.length === 0) return;
    yield batch as any[];
    if (batch.length < EXPORT_BATCH) return;
    cursor = (batch[batch.length - 1] as { id: string }).id;
  }
}

/**
 * Streams the order export as CSV (BOM + header + one line per order), bounded
 * by `range` and fetched in batches, with formula-safe escaping (csvLine).
 */
export function ordersCsvStream(branchIds: string[], range: ExportRange): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const it = orderBatches(branchIds, range, EXPORT_SELECT);
  let started = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(enc.encode('\uFEFF' + csvLine(['code', 'placed_at_ist', 'status', 'customer', 'total', 'payment_method', 'payment_state', 'source']) + '\n'));
        return;
      }
      const next = await it.next();
      if (next.done) { controller.close(); return; }
      const lines = next.value.map((o) =>
        csvLine([o.code, formatIst(o.placedAt, IST_STAMP), o.status, staffCustomerName(o) ?? o.customer.phone ?? '', Number(o.total).toFixed(2), paymentModeOf(o), PAYMENT_STATE_LABEL[orderPaymentState(o)], sourceLabel(o)]),
      );
      controller.enqueue(enc.encode(lines.join('\n') + '\n'));
    },
    async cancel() { await it.return(undefined); },
  });
}

/** Thrown when an XLSX export would exceed XLSX_MAX_ROWS. */
export class ExportTooLargeError extends Error {}

export async function ordersToXlsx(branchIds: string[], range: ExportRange): Promise<Buffer> {
  const total = await prisma.order.count({ where: { branchId: { in: branchIds }, placedAt: { gte: range.from, lte: range.to } } });
  if (total > XLSX_MAX_ROWS) throw new ExportTooLargeError(`That range has ${total} orders — pick a shorter range or download CSV.`);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Restaurant Manager';
  const ws = wb.addWorksheet('Orders');
  ws.columns = [
    { header: 'Code', key: 'code', width: 14 },
    { header: 'Placed (IST)', key: 'placed', width: 22 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Customer', key: 'customer', width: 22 },
    { header: 'Items', key: 'items', width: 50 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Payment', key: 'payment', width: 12 },
    { header: 'Payment state', key: 'paymentState', width: 18 },
    { header: 'Source', key: 'source', width: 10 }
  ];
  ws.getRow(1).font = { bold: true };
  for await (const batch of orderBatches(branchIds, range, { ...EXPORT_SELECT, items: { select: { quantity: true, name: true, selectedVariantName: true, modifiersSummary: true } } })) {
    for (const o of batch) {
      ws.addRow({
        code: o.code,
        placed: formatIst(o.placedAt, IST_STAMP),
        status: o.status,
        customer: staffCustomerName(o) ?? o.customer.phone ?? '',
        items: o.items.map((i: { quantity: number; name: string }) => `${i.quantity}× ${itemLabel(i)}`).join(', '),
        total: Number(o.total),
        payment: paymentModeOf(o),
        paymentState: PAYMENT_STATE_LABEL[orderPaymentState(o)],
        source: sourceLabel(o)
      });
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const IST_STAMP: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

type Num = { toString(): string } | number;
export interface InvoiceOrder {
  subtotal: Num; taxAmount: Num; deliveryFee: Num; packagingFee: Num; discountAmount: Num;
  walletApplied: Num; loyaltyApplied: Num; signupBonusApplied: Num; reservationDepositApplied: Num; total: Num;
  branch: { name: string; line1: string; city: string; state: string | null; postalCode: string; fssaiLicenseNumber: string | null; taxRatePct: number;
    restaurant: { legalName: string | null; gstin: string | null } };
}

/** SAC for restaurant and takeaway food services. */
const FOOD_SAC = '996331';
/** The built-in PDF fonts have no rupee sign. */
const rs = (n: number) => `${n < 0 ? '-' : ''}Rs. ${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Title, seller details and money lines of an invoice. The lines always add up to the total. */
export function invoiceContent(o: InvoiceOrder): { title: string; seller: string[]; lines: [label: string, amount: number][]; total: number } {
  const { restaurant } = o.branch;
  const gstin = restaurant.gstin?.trim() || null;
  const tax = Number(o.taxAmount);
  const taxable = clampTwo(Number(o.subtotal) - Number(o.discountAmount));
  // The branch rate may have changed since the order; print it only when it explains the tax that was charged.
  const rate = clampTwo((taxable * o.branch.taxRatePct) / 100) === tax ? o.branch.taxRatePct : null;
  const pct = (r: number) => (rate == null ? '' : ` (${clampTwo(r)}%)`);
  const cgst = clampTwo(tax / 2);
  const all: [string, number][] = [
    ['Food subtotal', Number(o.subtotal)],
    ['Discount', -Number(o.discountAmount)],
    ...(gstin
      ? ([[`CGST${pct((rate ?? 0) / 2)}`, cgst], [`SGST${pct((rate ?? 0) / 2)}`, clampTwo(tax - cgst)]] as [string, number][])
      : ([['Tax', tax]] as [string, number][])),
    ['Packing', Number(o.packagingFee)],
    ['Delivery', Number(o.deliveryFee)],
    ['Wallet', -Number(o.walletApplied)],
    ['Loyalty points', -Number(o.loyaltyApplied)],
    ['Signup bonus', -Number(o.signupBonusApplied)],
    ['Table deposit already paid', -Number(o.reservationDepositApplied)],
  ];
  const total = Number(o.total);
  const lines = all.filter(([, amount], i) => i === 0 || amount !== 0);
  const gap = clampTwo(total - lines.reduce((s, [, amount]) => s + amount, 0));
  if (gap !== 0) lines.push(['Other adjustment', gap]);
  return {
    title: gstin ? 'Tax invoice' : 'Bill of supply / receipt',
    seller: [
      restaurant.legalName?.trim() ? `Legal name: ${restaurant.legalName.trim()}` : '',
      `${o.branch.line1}, ${o.branch.city}, ${[o.branch.state, o.branch.postalCode].filter(Boolean).join(' ')}`,
      gstin ? `GSTIN: ${gstin}   SAC: ${FOOD_SAC}` : '',
      o.branch.fssaiLicenseNumber?.trim() ? `FSSAI licence: ${o.branch.fssaiLicenseNumber.trim()}` : '',
    ].filter(Boolean),
    lines,
    total,
  };
}

/** Null when the money for the order never arrived: there is nothing to bill. */
async function billedOrder(orderId: string) {
  const o = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true, customer: true, phoneOrder: { select: { callerName: true } }, address: true, branch: { include: { restaurant: { select: { name: true, legalName: true, gstin: true } } } }, payments: true }
  });
  return moneyNeverArrived(o) ? null : o;
}

/** The invoice as a receipt for a saved printer. */
export async function billHtml(orderId: string, paper: Paper, copies: number, print: boolean): Promise<string | null> {
  const o = await billedOrder(orderId);
  if (!o) return null;
  return renderBillHtml({
    ...invoiceContent(o),
    restaurantName: o.branch.restaurant.name,
    code: o.code,
    placedAt: o.placedAt,
    customer: [staffCustomerName(o), o.customer.phone].filter(Boolean).join(' · '),
    address: o.address && `${o.address.line1}, ${o.address.city} ${o.address.postalCode}`,
    items: o.items.map((i) => ({ name: itemLabel(i) + (i.isFreebie ? ' (free gift)' : ''), quantity: i.quantity, amount: Number(i.unitPrice) * i.quantity })),
    payment: PAYMENT_STATE_LABEL[orderPaymentState(o)],
  }, paper, copies, print);
}

/** Null when the money for the order never arrived: there is nothing to bill. */
export async function invoicePdf(orderId: string): Promise<Buffer | null> {
  const o = await billedOrder(orderId);
  if (!o) return null;
  const content = invoiceContent(o);
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  doc.fontSize(20).text(o.branch.restaurant.name);
  doc.fontSize(10).fillColor('#666');
  for (const line of content.seller) doc.text(line);
  doc.moveDown();
  doc.fillColor('#000').fontSize(14).text(`${content.title}: ${o.code}`);
  doc.fontSize(10).fillColor('#666').text(`Placed: ${formatIst(o.placedAt)}`);
  doc.moveDown();
  doc.fillColor('#000').fontSize(11).text(`Customer: ${staffCustomerName(o) ?? ''}  ${o.customer.phone ?? ''}`);
  if (o.address) doc.text(`Deliver to: ${o.address.line1}, ${o.address.city} ${o.address.postalCode}`);
  doc.moveDown();

  /** One table row: the first cell wraps, the others stay on its first line. */
  const row = (cells: [text: string, x: number, width: number][]) => {
    if (doc.y > 750) doc.addPage();
    const y = doc.y;
    const [first, ...rest] = cells;
    for (const [text, x, width] of rest) doc.text(text, x, y, { width, align: 'right', lineBreak: false });
    doc.text(first![0], first![1], y, { width: first![2] });
  };
  const item = (name: string, qty: string, price: string, amount: string) => row([[name, 50, 250], [qty, 305, 40], [price, 350, 95], [amount, 450, 95]]);
  const right = (label: string, amount: number) => row([[label, 250, 190], [rs(amount), 450, 95]]);

  doc.font('Helvetica-Bold');
  item('Item', 'Qty', 'Price', 'Amount');
  doc.font('Helvetica');
  for (const i of o.items) {
    item(itemLabel(i) + (i.isFreebie ? ' (free gift)' : ''), String(i.quantity), rs(Number(i.unitPrice)), rs(Number(i.unitPrice) * i.quantity));
  }
  doc.moveDown();
  for (const [label, amount] of content.lines) right(label, amount);
  doc.font('Helvetica-Bold');
  right('Total', content.total);
  doc.font('Helvetica');
  doc.moveDown();
  const mode = paymentModeOf(o);
  doc.fontSize(10).fillColor('#666').text(`Payment: ${mode === PG_PAYMENT_MODE ? PG_PAYMENT_MODE_LABEL : mode}`, 50);

  doc.end();
  return done;
}
