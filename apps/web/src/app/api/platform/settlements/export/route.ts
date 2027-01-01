/**
 * GET /api/platform/settlements/export?restaurantId=&from=&to=
 * Multi-sheet xlsx settlement report (Summary · Payout Breakup · Order Level ·
 * Discounts Summary · Tax) — the downloadable file partners expect. Super-admin.
 */
import { NextRequest } from 'next/server';
import type ExcelJS from 'exceljs';
import { HEADER_ROW, addReportHead, finishTable, newWorkbook, styleHeader } from '@/lib/branded-xlsx';
import { requireSuperAdminApi } from '@/server/api-auth';
import { buildSettlementReport, SETTLEMENT_DAYS } from '@/server/settlement';
import { prisma } from '@/server/db';
import { parseRange, periodText, reportRoute } from '@/server/reports/range';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INR = '₹#,##0.00;[Red]-₹#,##0.00;"-"';

export const GET = reportRoute(async (req: NextRequest) => {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const sp = new URL(req.url).searchParams;
  const restaurantId = sp.get('restaurantId') ?? '';
  if (!restaurantId) return new Response('restaurantId required', { status: 400 });
  if (!(await prisma.restaurant.count({ where: { id: restaurantId } }))) return new Response('Restaurant not found', { status: 404 });
  const { from, to } = parseRange(new URL(req.url), SETTLEMENT_DAYS);

  const rep = await buildSettlementReport(restaurantId, from, to);
  const wb = newWorkbook();

  // Summary
  const s = wb.addWorksheet('Summary');
  addReportHead(wb, s, { title: 'Partner settlement report', owner: rep.restaurant.name, period: periodText(from, to) });
  const meta: [string, string | number | null][] = [
    ['Restaurant', rep.restaurant.name], ['Legal entity', rep.restaurant.legalName], ['GSTIN', rep.restaurant.gstin],
    ['PAN', rep.restaurant.pan], ['Bank (masked)', rep.restaurant.bankAccountLast4 ? 'XXXX' + rep.restaurant.bankAccountLast4 : null],
    ['Settlement cycle', rep.restaurant.settlementCycle], ['Commission %', rep.restaurant.commissionPct],
    ['Period', `${rep.period.from} to ${rep.period.to}`],
    ['Delivered orders', rep.summary.deliveredOrders], ['Cancelled orders', rep.summary.cancelledOrders],
    ['Net order value', rep.summary.netOrderValue], ['Net deductions', rep.summary.netDeductions],
    ['Paid by Flavrly (offers, signup bonus)', rep.summary.netAdditions],
    ['Net settlement (negative: restaurant owes Flavrly)', rep.summary.netPayout],
    ['TCS % (check with your CA)', rep.taxes.tcsPct], ['TDS % (check with your CA)', rep.taxes.tdsPct],
    ['Orders the restaurant collected', rep.summary.directToMerchantOrders],
    ['Collected by the restaurant', rep.summary.collectedByMerchant],
    ['Owed by the restaurant on single orders', rep.summary.commissionReceivable],
    ['Orders to check (collecting account not recorded)', rep.summary.needsCheckOrders],
    ['Orders with rider cash not reconciled', rep.summary.cashPendingOrders],
    ['Held back', rep.summary.payoutHeld],
  ];
  const money = /^(Net |Paid by|Collected by|Owed by|Held back)/;
  let r = HEADER_ROW + 1;
  for (const [k, v] of meta) { s.getCell(`A${r}`).value = k; s.getCell(`A${r}`).font = { bold: true }; s.getCell(`B${r}`).value = v as ExcelJS.CellValue; if (money.test(k)) s.getCell(`B${r}`).numFmt = INR; r++; }
  s.getColumn(1).width = 46; s.getColumn(2).width = 30;

  // Payout Breakup
  const pb = wb.addWorksheet('Payout Breakup');
  pb.addRow(['S.no', 'Particular', 'Delivered', 'Cancelled', 'Total']); styleHeader(pb.getRow(1));
  for (const b of rep.payoutBreakup) {
    const row = pb.addRow([b.sno, b.particular, b.delivered, b.cancelled, b.total]);
    for (const c of [3, 4, 5]) row.getCell(c).numFmt = INR;
    if (['A', 'B', 'C', 'D', 'E', 'F', 'H'].includes(b.sno)) row.font = { bold: true };
  }
  pb.getColumn(2).width = 70; [3, 4, 5].forEach((c) => (pb.getColumn(c).width = 16));

  // Order Level
  const ol = wb.addWorksheet('Order Level');
  const olHeads = ['S.no', 'Order ID', 'Date', 'Status', 'Payment', 'Fulfillment', 'Discount construct',
    'Subtotal', 'Packaging', 'Delivery', 'Promo disc', 'Bonus disc', 'GST collected', 'Refunds', 'Net order value (A)',
    'Commissionable', 'Commission %', 'Commission', 'Payment fee', 'GST on fee', 'TCS', 'TDS', 'Govt charges',
    'Net deductions (C)', 'Paid by Flavrly (D)', 'Settlement (E)',
    'Settlement mode', 'Collected by restaurant (F)', 'Owed by restaurant', 'Held back (H)', 'Needs check', 'Rider cash pending'];
  ol.addRow(olHeads);
  rep.lines.forEach((l, i) => {
    const row = ol.addRow([i + 1, l.code, l.date, l.status, l.paymentMethod, l.fulfillmentType, l.discountConstruct,
      l.subtotal, l.packaging, l.delivery, l.discountPromo, l.discountBonus, l.gstCollected, l.refunded, l.netOrderValue,
      l.commissionableValue, l.commissionPct, l.commission, l.paymentFee, l.gstOnFee, l.tcs, l.tds, l.govtCharges,
      l.netDeductions, l.netAdditions, l.payout,
      l.settlementMode, l.collectedByMerchant, l.commissionReceivable, l.payoutHeld, l.needsCheck ? 'YES' : '', l.cashPending ? 'YES' : '']);
    for (let c = 8; c <= 26; c++) if (c !== 17) row.getCell(c).numFmt = INR;
    for (const c of [28, 29, 30]) row.getCell(c).numFmt = INR;
  });
  ol.columns.forEach((c, i) => (c.width = i < 7 ? 16 : 13));
  finishTable(ol, 1, olHeads.length);

  // Discounts Summary
  const ds = wb.addWorksheet('Discounts Summary');
  ds.addRow(['Discount construct', 'Orders', 'Subtotal', 'Discount given', 'Discount/order', 'Effective %']); styleHeader(ds.getRow(1));
  for (const d of rep.discountsSummary) {
    const row = ds.addRow([d.construct, d.orders, d.subtotal, d.discountGiven, d.discountPerOrder, d.effectivePct / 100]);
    [3, 4, 5].forEach((c) => (row.getCell(c).numFmt = INR)); row.getCell(6).numFmt = '0.0%';
  }
  ds.getColumn(1).width = 22; [2, 3, 4, 5, 6].forEach((c) => (ds.getColumn(c).width = 15));

  // Tax
  const tx = wb.addWorksheet('Tax & Compliance');
  tx.addRow(['Component', 'Basis', 'Rate', 'Period total']); styleHeader(tx.getRow(1));
  for (const t of rep.tax) { const row = tx.addRow([t.component, t.basis, t.rate, t.total]); row.getCell(4).numFmt = INR; }
  tx.getColumn(1).width = 32; tx.getColumn(2).width = 28; tx.getColumn(3).width = 16; tx.getColumn(4).width = 16;

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const fname = `flavrly-settlement_${rep.restaurant.name.replace(/[^a-z0-9]+/gi, '-')}_${rep.period.from}_${rep.period.to}.xlsx`;
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fname}"`,
      'Cache-Control': 'no-store',
    },
  });
});
