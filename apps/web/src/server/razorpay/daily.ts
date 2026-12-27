/**
 * Once a day, for every key owner: mirror settlements, write fee, tax, settlement id and UTR onto payments from
 * the reconciliation rows, and fetch disputes. Failed settlements send no webhook, so this is the only place they show.
 */
import { z } from 'zod';
import { prisma } from '../db';
import { log } from '../log';
import { decimalToPaise } from '../pg/money';
import { razorpayRequest, type RazorpayCreds } from '../payments/razorpay-api';
import { listRazorpayOwners, type RazorpayOwner } from '../payments/razorpay-creds';
import { saveRazorpayDispute } from './disputes';
import { applyRazorpayRefundEntity } from './refunds';
import { alertOperators, ownedPayment } from './shared';

/** Rows settle days after the payment, so the last days are read again on every run. */
const LOOKBACK_DAYS = 10;
const MAX_PAGES = 50;
const IST_OFFSET_MS = 5.5 * 60 * 60_000;

const Settlement = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  fees: z.number().int().nullish(),
  tax: z.number().int().nullish(),
  status: z.string(),
  utr: z.string().nullish(),
  created_at: z.number(),
});

const ReconRow = z.object({
  entity_id: z.string(),
  type: z.string(),
  amount: z.number().int().nullish(),
  credit: z.number().int().nullish(),
  fee: z.number().int().nullish(),
  tax: z.number().int().nullish(),
  settled_at: z.number().nullish(),
  settlement_id: z.string().nullish(),
  settlement_utr: z.string().nullish(),
});

async function fetchAll(creds: RazorpayCreds, path: string, count: number): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await razorpayRequest<{ items?: unknown[] }>(creds, 'GET', `${path}${sep}count=${count}&skip=${page * count}`);
    if (!Array.isArray(res.items)) throw new Error(`Razorpay sent no items for ${path}`);
    all.push(...res.items);
    if (res.items.length < count) return all;
  }
  // shortcut: stops at 50 pages, raise when an account outgrows it
  log.error({ path }, 'razorpay daily: too many pages, the rest was not read');
  return all;
}

/** One bad row must not hide the rest (a missed dispute is a lost dispute). */
async function each(rows: unknown[], fn: (row: unknown) => Promise<void>): Promise<{ read: number; failed: number }> {
  let failed = 0;
  for (const row of rows) {
    try {
      await fn(row);
    } catch (e) {
      failed++;
      log.error({ err: (e as Error).message, id: (row as { id?: string; entity_id?: string })?.id ?? (row as { entity_id?: string })?.entity_id }, 'razorpay daily: row failed');
    }
  }
  return { read: rows.length, failed };
}

async function settlements({ ownerId, creds }: RazorpayOwner) {
  const from = Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86_400;
  const rows = await fetchAll(creds, `/settlements?from=${from}&to=${Math.floor(Date.now() / 1000)}`, 100);
  return each(rows, async (raw) => {
    const s = Settlement.parse(raw);
    const mine = { id: s.id, credentialOwnerId: ownerId };
    const facts = { amountPaise: s.amount, feesPaise: s.fees ?? 0, taxPaise: s.tax ?? 0, status: s.status, utr: s.utr || null };
    await prisma.razorpaySettlement.createMany({ data: [{ ...mine, ...facts, gatewayCreatedAt: new Date(s.created_at * 1000) }], skipDuplicates: true });
    await prisma.razorpaySettlement.updateMany({ where: mine, data: facts });
    if (s.status === 'failed') {
      await alertOperators({
        ownerId,
        kind: 'settlement.failed',
        entityId: s.id,
        windowMin: 30 * 24 * 60,
        subject: `Razorpay settlement failed: ${s.id}`,
        body: `Razorpay could not send ₹${(s.amount / 100).toFixed(2)} to the bank account. Check the bank details in the Razorpay Dashboard.`,
      });
    }
  });
}

/**
 * Fee including tax. The docs disagree on whether a recon row's `fee` includes GST, so use what was actually
 * withheld (amount - credit) and fall back to nothing rather than a guess.
 */
function feeOf(r: z.infer<typeof ReconRow>): number | null {
  if (r.amount == null || r.credit == null) return null;
  const withheld = r.amount - r.credit;
  return r.credit > 0 && withheld >= (r.tax ?? 0) ? withheld : null;
}

async function recon(owner: RazorpayOwner) {
  const out = { matched: 0, unmatched: 0, failed: 0 };
  for (let back = 0; back < LOOKBACK_DAYS; back++) {
    const day = new Date(Date.now() + IST_OFFSET_MS - back * 86_400_000);
    const rows = await fetchAll(
      owner.creds,
      `/settlements/recon/combined?year=${day.getUTCFullYear()}&month=${day.getUTCMonth() + 1}&day=${day.getUTCDate()}`,
      1000,
    );
    const { failed } = await each(rows, async (raw) => {
      const r = ReconRow.parse(raw);
      if (r.type === 'refund') {
        // A Dashboard refund whose webhook was lost would otherwise let an operator give the money back twice.
        if (await prisma.refund.findFirst({ where: { providerRef: r.entity_id }, select: { id: true } })) return;
        await applyRazorpayRefundEntity(owner.ownerId, await razorpayRequest<unknown>(owner.creds, 'GET', `/refunds/${encodeURIComponent(r.entity_id)}`));
        return;
      }
      if (r.type !== 'payment') return;
      const p = await ownedPayment(owner.ownerId, r.entity_id);
      if (!p || (r.amount != null && r.amount !== decimalToPaise(p.amount))) {
        out.unmatched++; // often a sale outside Flavrly on the same Razorpay account
        return;
      }
      out.matched++;
      const fee = p.gatewayFeePaise ?? feeOf(r);
      await prisma.payment.update({
        where: { id: p.id },
        data: {
          gatewayFeePaise: fee,
          gatewayTaxPaise: p.gatewayTaxPaise ?? (fee === null ? null : (r.tax ?? null)),
          settlementId: r.settlement_id || p.settlementId,
          settlementUtr: r.settlement_utr || p.settlementUtr,
          settledAt: r.settled_at ? new Date(r.settled_at * 1000) : p.settledAt,
        },
      });
    });
    out.failed += failed;
  }
  return out;
}

async function disputes({ ownerId, creds }: RazorpayOwner) {
  return each(await fetchAll(creds, '/disputes', 100), (raw) => saveRazorpayDispute(ownerId, raw));
}

export async function runRazorpayDaily(): Promise<Record<string, unknown>> {
  const owners: Record<string, unknown> = {};
  for (const owner of await listRazorpayOwners()) {
    const result: Record<string, unknown> = {};
    for (const [name, step] of Object.entries({ disputes, settlements, recon })) {
      try {
        result[name] = await step(owner);
      } catch (e) {
        result[name] = { error: (e as Error).message };
        log.error({ owner: owner.ownerId, step: name, err: (e as Error).message }, 'razorpay daily: step failed');
      }
    }
    owners[owner.ownerId] = result;
  }
  return { owners };
}
