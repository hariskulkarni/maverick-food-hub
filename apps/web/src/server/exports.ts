import { prisma } from './db';
import { clampTwo } from '@/lib/utils';
import { formatIst } from '@/lib/ist';
import { FULFILLMENT_LABEL, itemLabel } from '@/lib/kot';
import { staffCustomerName } from '@/lib/phone-order';
import { publicFssai } from '@/lib/public-fssai';
import { renderBillHtml } from '@/lib/bill-ticket';
import type { Paper } from '@/lib/printers';
import { localLogo, renderInvoicePdf } from './invoice-pdf';
import { HEADER_ROW, addReportHead, finishTable, newWorkbook, xlsxCell } from '@/lib/branded-xlsx';
import { csvLine } from './reports/csv';
import { periodText } from './reports/range';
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
      where: { branchId: { in: branchIds }, isTest: false, placedAt: { gte: range.from, lte: range.to } },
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

export async function ordersToXlsx(branchIds: string[], range: ExportRange, owner?: string): Promise<Buffer> {
  const total = await prisma.order.count({ where: { branchId: { in: branchIds }, isTest: false, placedAt: { gte: range.from, lte: range.to } } });
  if (total > XLSX_MAX_ROWS) throw new ExportTooLargeError(`That range has ${total} orders — pick a shorter range or download CSV.`);
  const wb = newWorkbook();
  const ws = wb.addWorksheet('Orders');
  addReportHead(wb, ws, { title: 'Orders', owner, period: periodText(range.from, range.to) });
  const columns: [header: string, width: number, numFmt?: string][] = [
    ['Code', 16], ['Placed (IST)', 20, 'dd mmm yyyy hh:mm'], ['Status', 18], ['Customer', 24], ['Items', 50], ['Total', 13, '#,##0.00'], ['Payment', 24], ['Payment state', 20], ['Source', 12],
  ];
  ws.addRow(columns.map(([h]) => h));
  columns.forEach(([, width, numFmt], i) => { ws.getColumn(i + 1).width = width; if (numFmt) ws.getColumn(i + 1).numFmt = numFmt; });
  for await (const batch of orderBatches(branchIds, range, { ...EXPORT_SELECT, items: { select: { quantity: true, name: true, selectedVariantName: true, modifiersSummary: true } } })) {
    for (const o of batch) {
      ws.addRow([
        o.code,
        xlsxCell(o.placedAt).value,
        o.status,
        staffCustomerName(o) ?? o.customer.phone ?? '',
        o.items.map((i: { quantity: number; name: string }) => `${i.quantity}× ${itemLabel(i)}`).join(', '),
        Number(o.total),
        paymentModeOf(o),
        PAYMENT_STATE_LABEL[orderPaymentState(o)],
        sourceLabel(o),
      ]);
    }
  }
  finishTable(ws, HEADER_ROW, columns.length);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const IST_STAMP: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

type Num = { toString(): string } | number;
export interface InvoiceOrder {
  isTest?: boolean;
  placedAt: Date;
  subtotal: Num; taxAmount: Num; deliveryFee: Num; packagingFee: Num; discountAmount: Num;
  walletApplied: Num; loyaltyApplied: Num; signupBonusApplied: Num; reservationDepositApplied: Num; total: Num;
  branch: { name: string; line1: string; city: string; state: string | null; postalCode: string; fssaiLicenseNumber: string | null; fssaiExpiresOn: Date | null; fssaiCheckedOn: Date | null; taxRatePct: number;
    restaurant: { legalName: string | null; gstin: string | null } };
}

/** SAC for restaurant and takeaway food services. */
const FOOD_SAC = '996331';

/** Title, seller details and money lines of an invoice. The lines always add up to the total. */
export function invoiceContent(o: InvoiceOrder): { title: string; seller: string[]; lines: [label: string, amount: number][]; total: number } {
  const { restaurant, fssaiLicenseNumber, fssaiExpiresOn, fssaiCheckedOn } = o.branch;
  // An old bill keeps the licence that was valid then.
  const fssai = publicFssai(fssaiLicenseNumber, fssaiExpiresOn, fssaiCheckedOn, o.placedAt) ?? publicFssai(fssaiLicenseNumber, fssaiExpiresOn, fssaiCheckedOn);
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
    title: o.isTest ? 'Test order: not a bill' : gstin ? 'Tax invoice' : 'Bill of supply / receipt',
    seller: [
      restaurant.legalName?.trim() ? `Legal name: ${restaurant.legalName.trim()}` : '',
      `${o.branch.line1}, ${o.branch.city}, ${[o.branch.state, o.branch.postalCode].filter(Boolean).join(' ')}`,
      gstin ? `GSTIN: ${gstin}   SAC: ${FOOD_SAC}` : '',
      fssai ? `FSSAI licence: ${fssai}` : '',
    ].filter(Boolean),
    lines,
    total,
  };
}

/** Null when the money for the order never arrived: there is nothing to bill. */
async function billedOrder(orderId: string) {
  const o = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true, customer: true, phoneOrder: { select: { callerName: true } }, address: true, branch: { include: { restaurant: { select: { name: true, legalName: true, gstin: true, logoUrl: true } } } }, payments: true, reservation: { select: { table: { select: { name: true } } } } }
  });
  return moneyNeverArrived(o) ? null : o;
}

const billItemName = (i: Parameters<typeof itemLabel>[0] & { isFreebie: boolean }) => itemLabel(i) + (i.isFreebie ? ' (free gift)' : '');
const deliverTo = (o: { address: { line1: string; city: string; postalCode: string } | null }) => o.address && `Deliver to: ${o.address.line1}, ${o.address.city} ${o.address.postalCode}`;
const serviceOf = (o: { fulfillmentType: string; reservation: { table: { name: string } | null } | null }) =>
  [FULFILLMENT_LABEL[o.fulfillmentType] ?? o.fulfillmentType, o.reservation?.table && `Table ${o.reservation.table.name}`].filter(Boolean).join(' · ');

/** The invoice as a receipt for a saved printer. */
export async function billHtml(orderId: string, paper: Paper, copies: number, print: boolean): Promise<string | null> {
  const o = await billedOrder(orderId);
  if (!o) return null;
  return renderBillHtml({
    ...invoiceContent(o),
    restaurantName: o.branch.restaurant.name,
    branchName: o.branch.name,
    service: serviceOf(o),
    code: o.code,
    placedAt: o.placedAt,
    customer: [staffCustomerName(o), o.customer.phone].filter(Boolean).join(' · '),
    address: deliverTo(o),
    items: o.items.map((i) => ({ name: billItemName(i), quantity: i.quantity, amount: Number(i.unitPrice) * i.quantity })),
    payment: PAYMENT_STATE_LABEL[orderPaymentState(o)],
  }, paper, copies, print);
}

/** Null when the money for the order never arrived: there is nothing to bill. */
export async function invoicePdf(orderId: string): Promise<Buffer | null> {
  const o = await billedOrder(orderId);
  if (!o) return null;
  const { restaurant } = o.branch;
  const mode = paymentModeOf(o);
  return renderInvoicePdf({
    ...invoiceContent(o),
    restaurantName: restaurant.name,
    branchName: o.branch.name,
    restaurantLogo: await localLogo(restaurant.logoUrl),
    code: o.code,
    placedAt: o.placedAt,
    orderType: serviceOf(o),
    payment: mode === PG_PAYMENT_MODE ? PG_PAYMENT_MODE_LABEL : mode,
    paymentState: PAYMENT_STATE_LABEL[orderPaymentState(o)],
    customer: [staffCustomerName(o), o.customer.phone].filter((s): s is string => !!s),
    address: deliverTo(o),
    items: o.items.map((i) => ({ name: billItemName(i), quantity: i.quantity, price: Number(i.unitPrice), amount: Number(i.unitPrice) * i.quantity })),
  });
}
