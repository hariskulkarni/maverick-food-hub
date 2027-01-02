/**
 * Deletes old personal data once a super admin has switched it on (Platform > Security).
 * OFF by default: nothing is deleted, and the screen only counts what each rule would remove.
 * Run daily by the obs-retention job. Orders, payments, invoices and the audit log are never touched.
 *
 * Periods:
 *   - 365 days for sign-in records, messages and gateway messages. CERT-In (2022) asks for 180 days of
 *     logs; DPDP Rules 2025, rule 8(3), asks for at least one year from May 2027.
 *   - 90 days for old KYC provider replies: an unencrypted copy nothing reads. The document, its encrypted
 *     number, the result and the provider reference stay.
 * Tax and company books (72 months, 8 financial years) live in Order, Payment, Refund and the invoices.
 * Flavrly PG webhook bodies have their own 90-day rule (pg/inbox.ts); Novaryq events are pruned after 30.
 */
import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { log } from './log';
import { audit } from './audit';

const FLAG = 'data-retention';
export const RETENTION_BATCH = 5000;
const MAX_BATCHES = 200;

const older = (column: string, days: number) =>
  Prisma.sql`${Prisma.raw(`"${column}"`)} < timezone('utc', now()) - make_interval(days => ${days}::int)`;

interface Rule {
  key: string;
  label: string;
  days: number;
  /** false = the row stays and only the personal content in it is cleared. */
  deletesRow: boolean;
  table: string;
  where: Prisma.Sql;
  /** Column assignment for rules that keep the row. */
  set?: Prisma.Sql;
}

const RULES: Rule[] = [
  { key: 'messages', label: 'Sent messages (SMS, WhatsApp, email log)', days: 365, deletesRow: true, table: 'NotificationLog', where: older('createdAt', 365) },
  {
    // A rider's live session is renewed without updating lastSeenAt, so only a finished one may go.
    key: 'sessions', label: 'Finished sign-in sessions (address, device)', days: 365, deletesRow: true, table: 'UserSession',
    where: Prisma.sql`(${older('revokedAt', 365)} OR ("revokedAt" IS NULL AND ("client" IS NULL OR "client" IN ('admin-app', 'kitchen-app')) AND ${older('lastSeenAt', 365)}))`,
  },
  { key: 'login-codes', label: 'Login codes sent', days: 365, deletesRow: true, table: 'OtpToken', where: older('createdAt', 365) },
  {
    key: 'login-code-attempts', label: 'Login code attempts', days: 365, deletesRow: true, table: 'OtpAttempt',
    where: Prisma.sql`${older('updatedAt', 365)} AND ("lockedUntil" IS NULL OR "lockedUntil" < timezone('utc', now()))`,
  },
  { key: 'password-resets', label: 'Password reset requests', days: 365, deletesRow: true, table: 'PasswordResetToken', where: older('expiresAt', 365) },
  {
    // The row stays: its event id stops the same gateway message from being handled twice.
    // Razorpay and Flavrly PG replay from the stored body, so an unhandled one keeps it.
    key: 'gateway-messages', label: 'Payment gateway message contents (the event record stays)', days: 365, deletesRow: false, table: 'PaymentWebhookEvent',
    where: Prisma.sql`${older('createdAt', 365)} AND NOT jsonb_exists("rawPayload", 'redacted')
      AND ("processed" OR "deadLetteredAt" IS NOT NULL OR "provider" NOT IN ('razorpay', 'youpi'))`,
    set: Prisma.sql`"rawPayload" = jsonb_build_object('redacted', true, 'redactedAt', timezone('utc', now())::text)`,
  },
  {
    key: 'kyc-replies', label: 'Old KYC provider replies (the document stays)', days: 90, deletesRow: false, table: 'RiderKycDocument',
    where: Prisma.sql`"verifierResponse" IS NOT NULL AND COALESCE("verifiedAt", "submittedAt") < timezone('utc', now()) - make_interval(days => 90)`,
    set: Prisma.sql`"verifierResponse" = NULL`,
  },
];

/** Read fresh every time, so switching it off stops a running clean-up at its next batch. */
export async function dataRetentionEnabled(): Promise<boolean> {
  const row = await prisma.platformFlag.findUnique({ where: { key: FLAG } });
  return (row?.value as { enabled?: unknown } | null | undefined)?.enabled === true;
}

export async function setDataRetentionEnabled(enabled: boolean, userId: string): Promise<void> {
  const data = { value: { enabled }, updatedBy: userId };
  await prisma.platformFlag.upsert({ where: { key: FLAG }, create: { key: FLAG, ...data }, update: data });
}

export interface RetentionPreviewRow { key: string; label: string; days: number; deletesRow: boolean; due: number }

/** How many rows each rule would remove or clear right now. Changes nothing. */
export async function previewDataRetention(): Promise<RetentionPreviewRow[]> {
  const out: RetentionPreviewRow[] = [];
  for (const { key, label, days, deletesRow, table, where } of RULES) {
    const [row] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM ${Prisma.raw(`"${table}"`)} WHERE ${where}`;
    out.push({ key, label, days, deletesRow, due: row!.n });
  }
  return out;
}

/** One pass over every rule, in batches. Does nothing while the switch is off. */
export async function runDataRetention(batch = RETENTION_BATCH): Promise<{ enabled: boolean; done: Record<string, number>; failed: string[] }> {
  const done: Record<string, number> = {};
  const failed: string[] = [];
  if (!(await dataRetentionEnabled())) return { enabled: false, done, failed };
  for (const r of RULES) {
    const table = Prisma.raw(`"${r.table}"`);
    const due = Prisma.sql`"id" IN (SELECT "id" FROM ${table} WHERE ${r.where} LIMIT ${batch}::int)`;
    done[r.key] = 0;
    try {
      // shortcut: 200 batches per rule per day, the rest waits for the next run; raise it if a rule never catches up.
      for (let i = 0; i < MAX_BATCHES && (await dataRetentionEnabled()); i++) {
        const n = r.set
          ? await prisma.$executeRaw`UPDATE ${table} SET ${r.set} WHERE ${due}`
          : await prisma.$executeRaw`DELETE FROM ${table} WHERE ${due}`;
        done[r.key]! += n;
        if (n < batch) break;
      }
    } catch (e) {
      failed.push(r.key);
      log.error({ err: e, rule: r.key }, 'data retention rule failed');
    }
  }
  if (failed.length || Object.values(done).some((n) => n > 0)) {
    await audit('platform.data_retention.run', { actorRole: 'SYSTEM', entityType: 'DataRetention', after: { done, failed } });
  }
  return { enabled: true, done, failed };
}
