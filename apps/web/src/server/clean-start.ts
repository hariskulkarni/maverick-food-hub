/**
 * Clean start before go-live: removes all orders, customers and riders with everything that hangs on them.
 * Restaurants, menus, settings, payment connections, staff, training and the audit log stay.
 * Used only by scripts/clean-start.ts. One transaction: all or nothing. Files go after it is committed.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { BUG_FOLDER } from './bug-reports';
import { judgeBackup } from './observability/backup';
import { ACCOUNT_DELETED_REASON } from './offers';
import { DONE } from './remove-customers';
import { privateUploadsRoot, removePrivateFile } from './storage';

type Tx = Prisma.TransactionClient;
/** remove: which rows go. reset: [SET, WHERE] for rows that stay, run after the removal. */
type Rule = 'keep' | { remove?: string; reset?: [string, string] };

// Temporary tables made by prepare(): gone_user(uid), kept_order(oid), paid(...).
const ALL: Rule = { remove: 'true' };
const gone = (col: string) => `"${col}" IN (SELECT uid FROM gone_user)`;
const ofOrder = (col = 'orderId') => `NOT EXISTS (SELECT 1 FROM kept_order WHERE oid = "${col}")`;
const ofAttempt = `("attemptId" IS NULL OR "attemptId" IN (SELECT "id" FROM "PgPaymentAttempt" WHERE ${ofOrder()}))`;
const mine: Rule = { remove: gone('userId') };

/** Every table, children before parents. The type and a test refuse a model that is missing here. */
export const CLEAN_START: Record<Prisma.ModelName, Rule> = {
  // Payments. kept_order is empty unless paid records are kept.
  PgLimitReservation: { remove: ofAttempt },
  PgPaymentEvidence: { remove: ofAttempt, reset: [`"meta" = NULL`, 'true'] },
  PgAllocation: { remove: ofAttempt },
  PgRefundRecord: {
    remove: `"refundId" IN (SELECT "id" FROM "Refund" WHERE ${ofOrder()})`,
    reset: [`"destinationRef" = NULL`, `"completedAt" IS NOT NULL`], // an open refund still needs to know where to
  },
  PgBankTransaction: {
    remove: `NOT EXISTS (SELECT 1 FROM "PgAllocation" a WHERE a."bankTransactionId" = "PgBankTransaction"."id")
      AND NOT EXISTS (SELECT 1 FROM "PgRefundRecord" r WHERE r."bankTransactionId" = "PgBankTransaction"."id")`,
    reset: [`"counterpartyMasked" = NULL, "narrationRedacted" = NULL`, 'true'],
  },
  PgPaymentAttempt: { remove: ofOrder() },
  PgReconException: { remove: ofOrder() },
  PgFinancialEvent: ALL, // append-only, see applyCleanStart
  PgStatementImport: ALL,
  PgOutbox: ALL,
  PgAccountDailyUsage: ALL,
  PaymentWebhookEvent: ALL,
  RazorpayDispute: { remove: ofOrder() },
  Refund: {
    remove: ofOrder(),
    reset: [`"reason" = NULL, "providerData" = CASE WHEN jsonb_typeof("providerData") = 'object' THEN "providerData" - '_statusResponse' ELSE "providerData" END`, 'true'],
  },
  Payment: {
    remove: ofOrder(),
    reset: [`"providerData" = CASE WHEN jsonb_typeof("providerData") = 'object' THEN "providerData" - '{_statusResponse,_rail,_instrument}'::text[] ELSE "providerData" END`, 'true'],
  },
  RazorpaySettlement: { remove: `NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."settlementId" = "RazorpaySettlement"."id")` },

  // Riders
  RiderTripSummary: ALL, CallLog: ALL, CodCollection: ALL, BatchInvitation: ALL, RiderArrival: ALL, RiderAssignment: ALL,
  DeliveryLocationPing: ALL, RiderPayoutOverride: ALL, RiderHeartbeat: ALL, RiderStatusEvent: ALL, RiderDeviceSnapshot: ALL,
  RiderDeviceSample: ALL, RiderSpoofEvent: ALL, RiderIntegrityState: ALL, RiderKycDocument: ALL, RiderBirthDate: ALL, RiderPayout: ALL,
  RiderIncentiveProgress: ALL, RiderEmergencyContact: ALL, SosAlert: ALL, RiderIncidentReport: ALL, TripShare: ALL, RiderShift: ALL,
  RiderPreferences: ALL, RiderReferral: ALL, RiderTrainingProgress: ALL, RiderSupportMessage: ALL, RiderSupportTicket: ALL,
  RiderConversationMessage: ALL, RiderConversation: ALL, RiderApplication: ALL, RiderProfile: ALL,

  // Orders
  NovaryqOrderSync: ALL, NovaryqWebhookEvent: ALL, PhoneOrder: ALL, OrderEvent: ALL, OrderDispatchPlan: ALL, OrderEscalation: ALL,
  OrderFeedback: ALL, ReviewRequest: ALL, ReviewRequestOptOut: ALL, ServiceRecoveryTicket: ALL, SupportTicket: ALL,
  CouponRedemption: ALL, OfferRedemption: ALL, OrderedPhone: ALL, PrintJob: ALL, Job: ALL, NotificationLog: ALL,
  RestaurantPrepStat: ALL, ZoneSupplyDemand: ALL,
  AlertDebounce: { remove: `"entityType" NOT IN ('ObsAlert', 'Branch', 'IntegrationCredential', 'Platform', 'Novaryq')` },
  InventoryMovement: { remove: `"refOrderId" IS NOT NULL` },
  WalletTransaction: ALL, LoyaltyTransaction: ALL, SignupBonusLedger: ALL,
  OrderItem: { remove: ofOrder(), reset: [`"notes" = NULL`, 'true'] },
  OrderStatusEvent: { remove: ofOrder(), reset: [`"actorId" = NULL, "note" = NULL`, 'true'] },
  Order: {
    remove: ofOrder('id'),
    reset: [`"addressId" = NULL, "customerNotes" = NULL, "deliveryOtp" = NULL, "pickupCode" = NULL, "cancelReason" = NULL, "reservationId" = NULL, "clientRequestId" = NULL`, 'true'],
  },
  Reservation: ALL,

  // Customers. Staff who ordered lose the trading part only. Codes won in a challenge are offers made for one person.
  Offer: { remove: `"id" IN (SELECT "offerId" FROM "ChallengeReward")`, reset: [`"usedCount" = 0`, `"usedCount" <> 0`] },
  ChallengeReward: ALL, ChallengeProgress: ALL,
  Wallet: ALL, LoyaltyAccount: ALL, SignupBonusGrant: ALL, Referral: ALL,
  PasswordResetToken: mine, EmailConfirmation: mine, StaffDevice: mine, UserSession: mine, Address: mine, WebPushSubscription: mine, FavoriteRestaurant: mine,
  FavoriteItem: mine, TotpRecoveryCode: mine, TrainingLessonCompletion: mine, TrainingQuizAttempt: mine, TrainingCertificate: mine,
  HelpArticleFeedback: mine,
  OtpToken: { remove: `"phone" NOT IN (SELECT "phone" FROM "User" WHERE "phone" IS NOT NULL AND NOT ${gone('id')})` },
  OtpAttempt: { remove: `"phone" NOT IN (SELECT "phone" FROM "User" WHERE "phone" IS NOT NULL AND NOT ${gone('id')})` },
  HelpSearchLog: { reset: [`"userId" = NULL`, gone('userId')] },
  ObsErrorLog: { reset: [`"userId" = NULL`, gone('userId')] },
  // As eraseBugReports does. The pictures go after the commit.
  BugReport: { reset: [`"userId" = NULL, "contact" = NULL, "message" = 'Removed with the account.', "notes" = NULL, "screenshotRef" = NULL`, gone('userId')] },
  User: {
    remove: `${gone('id')} AND NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."customerId" = "User"."id")`,
    // Left over: the customer of a kept paid order, emptied as eraseCustomer does.
    reset: [`"name" = 'Deleted account', "email" = NULL, "phone" = NULL, "avatarUrl" = NULL, "passwordHash" = NULL, "currentSessionId" = NULL,
      "phoneVerifiedAt" = NULL, "favoriteCuisines" = '{}', "isTestAccount" = false, "suspendedReason" = '${ACCOUNT_DELETED_REASON}'`, gone('id')],
  },

  // Counters of things that stay
  Coupon: { reset: [`"usedCount" = 0`, `"usedCount" <> 0`] },
  Challenge: { reset: [`"totalIssued" = 0`, `"totalIssued" <> 0`] },
  FreebieRule: { reset: [`"totalGranted" = 0`, `"totalGranted" <> 0`] },
  QrCode: { reset: [`"scanCount" = 0, "orderCount" = 0`, `"scanCount" + "orderCount" <> 0`] },
  GoogleReview: { reset: [`"matchedOrderId" = NULL, "matchConfidence" = NULL`, `"matchedOrderId" IS NOT NULL AND ${ofOrder('matchedOrderId')}`] },

  Brand: 'keep', Restaurant: 'keep', RestaurantUser: 'keep', Branch: 'keep', BranchUser: 'keep', DeliveryZone: 'keep', OperatingHours: 'keep',
  RestaurantTable: 'keep', Printer: 'keep', OnboardingProgress: 'keep', ApprovalRequest: 'keep',
  MenuSnapshot: 'keep', Category: 'keep', CategoryAvailability: 'keep', MenuItem: 'keep', MenuItemVariant: 'keep', ModifierGroup: 'keep',
  ModifierOption: 'keep', MenuItemAvailability: 'keep', Combo: 'keep', ComboItem: 'keep', CrossSell: 'keep', InventoryItem: 'keep',
  CouponCampaign: 'keep', OfferCategoryScope: 'keep', OfferItemScope: 'keep', OfferSchedule: 'keep', HappyHourRule: 'keep', HappyHourSchedule: 'keep', SignupBonusConfig: 'keep',
  DeliveryPayoutRule: 'keep', RiderIncentive: 'keep', RiderIntegrityConfig: 'keep', SurgeZone: 'keep',
  IntegrationCredential: 'keep', PgReceivingAccount: 'keep', RazorpayTestPayment: 'keep', NovaryqLocationLink: 'keep', NovaryqItemLink: 'keep',
  // Real Google reviews, and what was made of them
  ReviewReply: 'keep', ReviewAutoReplyConfig: 'keep', ReviewResponseSettings: 'keep', ReviewReplyTemplate: 'keep', ReviewAnalysis: 'keep',
  ReviewInsightsSnapshot: 'keep', ReviewRequestConfig: 'keep', YoupiDailyUsage: 'keep', YoupiFeatureRequest: 'keep',
  TrainingModule: 'keep', TrainingLesson: 'keep', TrainingQuestion: 'keep', HelpCategory: 'keep', HelpArticle: 'keep', HelpArticleVersion: 'keep',
  SiteContent: 'keep', AppVersion: 'keep', AppRelease: 'keep', PlatformFlag: 'keep', LoginLockout: 'keep', BugReportKey: 'keep',
  AuditLog: 'keep', ErrorLog: 'keep', JobLease: 'keep', PgJobLease: 'keep',
  ObsProbe: 'keep', ObsProbeEvent: 'keep', ObsRequestMinute: 'keep', ObsEventMinute: 'keep', ObsJobRun: 'keep', ObsAlert: 'keep', ObsAlertMute: 'keep',
};

/** Folders that hold only pictures and papers of customers, riders and deliveries. */
function folders(): string[] {
  const pub = ['feedback', 'delivery-photos', 'rider-avatars', 'rider-incidents', 'rider-kyc'];
  // The second root is where nginx reads (deploy/nginx.conf), usually the same folder through a link.
  return [
    ...[path.join(process.cwd(), 'public/uploads'), '/var/www/restaurant-manager/uploads'].flatMap((r) => pub.map((d) => path.join(r, d))),
    path.join(privateUploadsRoot(), 'rider-kyc'),
  ];
}

/** Files older than `before`, each once. With `remove` they are deleted; `left` could not be. */
async function files(before: number, remove: boolean) {
  const out = { files: 0, left: 0 };
  const seen = new Set<string>();
  for (const dir of folders()) {
    const root = await fs.realpath(dir).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (!root || seen.has(root)) continue;
    seen.add(root);
    for (const e of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue;
      const file = path.join(e.parentPath, e.name);
      const st = await fs.stat(file).catch(() => null);
      if (!st || st.mtimeMs >= before) continue;
      out.files++;
      if (remove) await fs.unlink(file).catch(() => { out.left++; });
    }
  }
  return out;
}

/** keepPaidRecords: orders really paid through Razorpay stay. Other online payments go. */
export interface CleanStartOptions { keepPaidRecords?: boolean }

/** Fills the temporary tables and counts. Real money: paid online, not with the mock provider or Razorpay test keys. */
async function prepare(tx: Tx, { keepPaidRecords = false }: CleanStartOptions) {
  await tx.$executeRaw`
    CREATE TEMP TABLE gone_user ON COMMIT DROP AS SELECT u."id" AS uid FROM "User" u
    WHERE u."role" IN ('CUSTOMER', 'RIDER')
      AND NOT EXISTS (SELECT 1 FROM "Restaurant" r WHERE r."ownerUserId" = u."id")
      AND NOT EXISTS (SELECT 1 FROM "Brand" b WHERE b."ownerUserId" = u."id")
      AND NOT EXISTS (SELECT 1 FROM "RestaurantUser" m WHERE m."userId" = u."id")
      AND NOT EXISTS (SELECT 1 FROM "BranchUser" m WHERE m."userId" = u."id")`;
  await tx.$executeRaw`
    CREATE TEMP TABLE paid ON COMMIT DROP AS
    SELECT p."orderId" AS oid, o."code", o."status"::text AS status, p."providerName" AS provider, COALESCE(p."gatewayPaymentId", p."providerRef") AS ref, p."amount",
      LEAST(p."amount", COALESCE(
        (SELECT sum(r."amount") FROM "Refund" r WHERE r."paymentId" = p."id" AND r."status" = 'COMPLETED' AND r."destination" = 'ORIGINAL_PAYMENT'),
        CASE WHEN p."status" = 'REFUNDED' THEN p."amount" ELSE 0 END)) AS refunded,
      o."createdAt" AS ordered_at, p."createdAt" AS paid_at, p."settledAt" AS settled_at
    FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
    WHERE p."method" NOT IN ('COD', 'WALLET') AND (p."status" IN ('CAPTURED', 'REFUNDED') OR p."extraCapturedAt" IS NOT NULL)
      AND COALESCE(p."providerName", '') <> 'mock' AND COALESCE(p."gatewayKeyId", '') NOT LIKE 'rzp\\_test\\_%'
    UNION ALL
    SELECT NULL, v."code", v."status"::text, 'table deposit', v."depositPaymentRef", v."depositAmount", 0, v."createdAt", v."createdAt", NULL
    FROM "Reservation" v WHERE v."depositPaid" AND v."depositPaymentRef" IS NOT NULL AND v."depositPaymentRef" NOT LIKE 'mock%'`;
  await tx.$executeRawUnsafe(`CREATE TEMP TABLE kept_order ON COMMIT DROP AS SELECT DISTINCT oid FROM paid WHERE ${keepPaidRecords === true} AND oid IS NOT NULL AND provider = 'razorpay'`);

  const finished = [...DONE, 'COMPLETED', 'NO_SHOW'];
  const [n] = await tx.$queryRaw<Record<string, number>[]>`
    SELECT (SELECT count(*) FROM "Order" WHERE "id" NOT IN (SELECT oid FROM kept_order))::int AS orders,
      (SELECT count(*) FROM kept_order)::int AS "keptOrders",
      (SELECT count(*) FROM gone_user g JOIN "User" u ON u."id" = g.uid WHERE u."role" = 'CUSTOMER')::int AS customers,
      (SELECT count(*) FROM gone_user g JOIN "User" u ON u."id" = g.uid WHERE u."role" = 'RIDER')::int AS riders,
      (SELECT count(*) FROM "User" WHERE "role" IN ('CUSTOMER', 'RIDER') AND "id" NOT IN (SELECT uid FROM gone_user))::int AS "accountsThatStay",
      (SELECT COALESCE(sum("balance"), 0) FROM "Wallet")::float8 AS "walletRupees",
      (SELECT count(DISTINCT oid) FROM paid)::int AS "paidOrders",
      (SELECT COALESCE(sum("amount"), 0) FROM paid WHERE oid IS NOT NULL)::float8 AS "paidRupees",
      (SELECT count(DISTINCT oid) FROM paid WHERE refunded < "amount")::int AS "notRefundedOrders",
      (SELECT COALESCE(sum("amount" - refunded), 0) FROM paid WHERE oid IS NOT NULL)::float8 AS "notRefundedRupees",
      (SELECT count(*) FROM paid WHERE oid IS NULL)::int AS "paidTableDeposits",
      (SELECT COALESCE(sum("amount"), 0) FROM paid WHERE oid IS NULL)::float8 AS "depositRupees",
      (SELECT count(DISTINCT "code") FROM paid WHERE refunded < "amount" AND status <> ALL(${finished})
        AND GREATEST(ordered_at, paid_at) > timezone('utc', now()) - interval '24 hours')::int AS "activePaidLast24h",
      (SELECT count(*) FROM "Payment" WHERE "method" NOT IN ('COD', 'WALLET') AND "status" IN ('PENDING', 'AUTHORIZED')
        AND "createdAt" > timezone('utc', now()) - interval '24 hours')::int AS "waitingForPaymentLast24h"`;
  const statuses = await tx.$queryRaw<{ status: string; n: number }[]>`SELECT "status"::text AS status, count(*)::int AS n FROM "Order" GROUP BY 1 ORDER BY 1`;
  return {
    ...(n as { orders: number; customers: number; riders: number; activePaidLast24h: number; paidOrders: number } & Record<string, number>),
    expect: n!.orders! + n!.customers! + n!.riders!,
    ordersByStatus: Object.fromEntries(statuses.map((s) => [s.status, s.n])),
    keepPaidRecords,
  };
}

const TIMES = { maxWait: 30_000, timeout: 15 * 60_000 };
const auditRow = (action: string, after: Prisma.InputJsonValue) => ({ data: { action, actorRole: 'SYSTEM', entityType: 'Platform', after } });

/** Changes nothing but one audit log row with the counts. */
export async function previewCleanStart(opts: CleanStartOptions = {}) {
  const counts = await prisma.$transaction((tx) => prepare(tx, opts), TIMES);
  const out = { ...counts, files: (await files(Date.now(), false)).files };
  await prisma.auditLog.create(auditRow('golive.clean.preview', out));
  return out;
}

/** The owner's list to match against the payment gateway. No personal data. Returns null when nothing was paid. */
async function writePaidList(tx: Tx, dir: string): Promise<string | null> {
  const rows = await tx.$queryRaw<Record<string, unknown>[]>`
    SELECT "code" AS order_code, status, provider, ref AS payment_id, "amount"::text AS amount, refunded::text AS refunded, ordered_at, paid_at, settled_at FROM paid ORDER BY paid_at, "code"`;
  if (!rows.length) return null;
  const cell = (v: unknown) => `"${(v instanceof Date ? v.toISOString() : String(v ?? '')).replace(/"/g, '""')}"`;
  const file = path.join(dir, `paid-orders-before-clean-start-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(file, [Object.keys(rows[0]!), ...rows.map(Object.values)].map((r) => r.map(cell).join(',')).join('\n') + '\n', { mode: 0o600, flag: 'wx', flush: true });
  return file;
}

export async function applyCleanStart(opts: CleanStartOptions & { expect: number; listDir: string; includeRecentPaid?: boolean }) {
  // shortcut: local disk only (what production uses); add a delete to the S3 driver before setting STORAGE_DRIVER=s3.
  if (process.env.STORAGE_DRIVER === 's3') throw new Error('Files on S3 cannot be removed by this tool. Nothing was changed.');
  const flag = await prisma.platformFlag.findUnique({ where: { key: 'last-backup' } });
  const backup = judgeBackup(flag?.value);
  if (backup.status !== 'ok' || backup.ageHours !== 0) throw new Error('No successful backup in the last hour. Make one first. Nothing was changed.');

  try {
    const { counts, list, pictures, before } = await prisma.$transaction(async (tx) => {
      // Nobody can write to these tables until the commit, so nothing slips in after the count.
      await tx.$executeRaw`SET LOCAL lock_timeout = '30s'`;
      const names = Object.entries(CLEAN_START).filter(([, r]) => r !== 'keep').map(([t]) => `"${t}"`);
      await tx.$executeRawUnsafe(`LOCK TABLE ${names.join(', ')} IN SHARE ROW EXCLUSIVE MODE`);
      const counts = await prepare(tx, opts);
      const before = Date.now();
      if (counts.expect !== opts.expect) throw new Error(`The number is now ${counts.expect}, not ${opts.expect}. Make a new preview. Nothing was changed.`);
      if (counts.activePaidLast24h && !opts.includeRecentPaid) {
        throw new Error(`${counts.activePaidLast24h} active orders or bookings were paid online in the last 24 hours and not refunded. Finish or refund them, or add --include-recent-paid. Nothing was changed.`);
      }
      const list = await writePaidList(tx, opts.listDir);
      const pictures = await tx.$queryRawUnsafe<{ ref: string }[]>(`SELECT "screenshotRef" AS ref FROM "BugReport" WHERE "screenshotRef" IS NOT NULL AND ${gone('userId')}`);

      const removed: Record<string, number> = {};
      for (const [table, rule] of Object.entries(CLEAN_START)) {
        if (rule === 'keep') continue;
        if (table === 'PgFinancialEvent') {
          // A trigger refuses DELETE on this ledger, on purpose. The owner asked for all test payments to go, so
          // the whole table is emptied; with paid records kept it stays whole.
          if (opts.keepPaidRecords) continue;
          removed[table] = await tx.pgFinancialEvent.count();
          await tx.$executeRaw`TRUNCATE "PgFinancialEvent"`;
          continue;
        }
        if (rule.remove) removed[table] = await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE ${rule.remove}`);
        if (rule.reset) await tx.$executeRawUnsafe(`UPDATE "${table}" SET ${rule.reset[0]} WHERE ${rule.reset[1]}`);
      }
      // Its picture is in a folder that is emptied below.
      await tx.$executeRaw`UPDATE "User" SET "avatarUrl" = NULL WHERE "avatarUrl" LIKE '%/uploads/rider-avatars/%'`;
      const rows = Object.fromEntries(Object.entries(removed).filter(([, n]) => n > 0));
      await tx.auditLog.create(auditRow('golive.clean.apply', { ...counts, paidListWritten: !!list, rows }));
      return { counts, list, pictures, before };
    }, TIMES);

    const swept = await files(before, true);
    for (const { ref } of pictures) {
      swept.files++;
      if (!(await removePrivateFile(ref, BUG_FOLDER))) swept.left++;
    }
    await prisma.auditLog.create(auditRow('golive.clean.files', { removed: swept.files - swept.left, left: swept.left }));
    return { ...counts, files: swept.files - swept.left, filesLeft: swept.left, list };
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    if (code === 'P2010' && /55P03|40P01/.test(message)) throw new Error('The site is too busy right now. Nothing was changed, try again.');
    throw e;
  }
}
