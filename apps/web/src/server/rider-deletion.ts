/**
 * Rider account deletion. The rider asks (request → support ticket + staff
 * alert); a super admin completes it once nothing is owed either way.
 *
 * Removed: identity documents and their files, date of birth, name, phone, email, photo,
 * vehicle number, push token, last location, emergency contacts, applications,
 * UPI IDs, referral contacts.
 * Kept without name, phone and UPI ID: deliveries, payouts and cash records, which
 * the accounts still need, and closed tickets, incidents, SOS records and chats.
 * An open ticket, incident or SOS alert stays as it is until it is closed; then
 * staff run the deletion again.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import { DELETION_TICKET_SUBJECT } from '@/lib/rider-consent';
import { prisma } from './db';
import { isPrivateRef, privateUploadsRoot } from './storage';
import { codCashInHand } from './rider-cod';
import { computeAvailableBalance } from './rider-payments';
import { activeAssignmentCount } from './rider-eligibility';
import { UNDECIDED_FAILED_TRIP } from './rider-trip-pay';
import { revokeAllSessions } from './platform-user-admin';
import { eraseBugReports } from './bug-reports';
import { log } from './log';

/**
 * Delete one stored KYC file. False = it is still there.
 * shortcut: local disk only (what production uses); add a delete to the S3
 * driver before setting STORAGE_DRIVER=s3.
 */
export async function removeKycFile(fileUrl: string): Promise<boolean> {
  if (process.env.STORAGE_DRIVER === 's3') return false;
  const [root, key] = isPrivateRef(fileUrl)
    ? [privateUploadsRoot(), fileUrl.slice('private:'.length)]
    : [path.join(process.cwd(), 'public'), fileUrl.replace(/^\//, '')];
  const full = path.resolve(root, key);
  // Check the resolved path, so '..' in a stored key cannot reach other files.
  const kycDirs = ['rider-kyc', 'uploads/rider-kyc'].map((d) => path.resolve(root, d) + path.sep);
  if (!kycDirs.some((d) => full.startsWith(d))) return false;
  try {
    await fs.unlink(full);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return true;
    log.error({ err: (e as Error).message }, 'KYC file delete failed');
    return false;
  }
}

/** What must be settled before the account can be deleted. Empty = ready. */
export async function deletionBlockers(riderId: string): Promise<string[]> {
  const [active, cash, owed, openPayouts, undecided] = await Promise.all([
    activeAssignmentCount(riderId),
    codCashInHand(prisma, riderId),
    computeAvailableBalance(riderId),
    prisma.riderPayout.count({ where: { riderId, status: { in: ['REQUESTED', 'PROCESSING'] } } }),
    prisma.riderAssignment.count({ where: { riderId, ...UNDECIDED_FAILED_TRIP } }),
  ]);
  const out: string[] = [];
  if (active > 0) out.push(`${active} active ${active === 1 ? 'delivery' : 'deliveries'}`);
  if (cash > 0) out.push(`₹${cash} of collected cash not yet deposited`);
  if (owed > 0) out.push(`₹${owed} of earnings not yet withdrawn`);
  if (openPayouts > 0) out.push(`${openPayouts} ${openPayouts === 1 ? 'payout' : 'payouts'} not yet completed`);
  if (undecided > 0) out.push(`${undecided} failed ${undecided === 1 ? 'delivery' : 'deliveries'} without a decision on the pay`);
  return out;
}

const DELETED_NAME = 'Deleted rider';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Takes names, phone numbers, UPI IDs and e-mail addresses out of free text. */
export function scrubDetails(text: string, names: string[]): string {
  let out = text.replace(/\S+@\S+/g, '[removed]').replace(/(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[removed]');
  const words = names.flatMap((n) => [n.trim(), ...n.trim().split(/\s+/)]).filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
  for (const w of words) out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escapeRe(w)}(?![\\p{L}\\p{M}])`, 'giu'), '[removed]');
  return out;
}

/** Returns how many open cases were left as they are. */
async function eraseRiderTraces(tx: Prisma.TransactionClient, riderId: string, user: { name: string | null; phone: string | null }): Promise<number> {
  const [tickets, complaints, incidents, alerts, chats, payouts] = await Promise.all([
    tx.riderSupportTicket.findMany({ where: { riderId }, include: { messages: true } }),
    tx.supportTicket.findMany({ where: { riderId } }),
    tx.riderIncidentReport.findMany({ where: { riderId } }),
    tx.sosAlert.findMany({ where: { riderId } }),
    tx.riderConversationMessage.findMany({ where: { conversation: { riderId } } }),
    tx.riderPayout.findMany({ where: { riderId } }),
  ]);
  // On a second run the account has no name any more; the deletion ticket still has it.
  const names = [...new Set([user.name, ...tickets.flatMap((t) => t.messages.filter((m) => m.fromRider).map((m) => m.authorName))])].filter((n): n is string => !!n && n !== DELETED_NAME);
  const clean = <T extends string | null>(s: T) => (s ? scrubDetails(s, names) : s) as T;

  const closed = (x: { status: string }) => ['RESOLVED', 'CLOSED', 'CANCELLED'].includes(x.status);
  const cases = tickets.filter((t) => t.subject !== DELETION_TICKET_SUBJECT);
  const open = [...cases, ...complaints, ...incidents, ...alerts].filter((x) => !closed(x)).length;
  // The deletion ticket keeps the name until the last open case is closed: the next run needs it.
  for (const t of open ? cases.filter(closed) : tickets) {
    await tx.riderSupportTicket.update({ where: { id: t.id }, data: { subject: clean(t.subject) } });
    for (const m of t.messages) await tx.riderSupportMessage.update({ where: { id: m.id }, data: { body: clean(m.body), ...(m.fromRider ? { authorName: null } : {}) } });
  }
  for (const c of complaints.filter(closed)) await tx.supportTicket.update({ where: { id: c.id }, data: { message: clean(c.message), resolution: clean(c.resolution) } });
  for (const i of incidents.filter(closed)) await tx.riderIncidentReport.update({ where: { id: i.id }, data: { description: clean(i.description), resolution: clean(i.resolution) } });
  for (const s of alerts.filter(closed)) await tx.sosAlert.update({ where: { id: s.id }, data: { note: clean(s.note), resolvedNote: clean(s.resolvedNote) } });
  for (const m of chats) await tx.riderConversationMessage.update({ where: { id: m.id }, data: { body: clean(m.body), ...(m.sender === 'RIDER' ? { senderName: null } : {}) } });
  // The bank reference stays as proof of the payment.
  for (const p of payouts) await tx.riderPayout.update({ where: { id: p.id }, data: { upiId: null, note: clean(p.note) } });
  const ten = user.phone?.replace(/\D/g, '').slice(-10);
  await tx.riderReferral.updateMany({
    where: { OR: [{ referrerId: riderId }, ...(ten ? [{ refereePhone: ten }] : [])] },
    data: { refereePhone: null, refereeName: null },
  });
  return open;
}

/** `openCases`: tickets, incidents and SOS alerts that keep the rider's details until they are closed. */
export type DeleteRiderResult = { ok: true; filesLeft: number; openCases: number } | { ok: false; status: number; error: string };

export async function deleteRiderAccount(riderId: string): Promise<DeleteRiderResult> {
  const rider = await prisma.riderProfile.findUnique({
    where: { id: riderId },
    select: { id: true, userId: true, user: { select: { role: true, name: true, phone: true, deletedAt: true } }, kycDocuments: { select: { id: true, fileUrl: true } } },
  });
  if (!rider) return { ok: false, status: 404, error: 'Rider not found.' };
  if (rider.user.role !== 'RIDER') return { ok: false, status: 409, error: 'This account is not a rider account.' };
  const blockers = await deletionBlockers(riderId);
  if (blockers.length > 0) return { ok: false, status: 409, error: `Settle first: ${blockers.join(', ')}.` };

  // Files first. A document row is dropped only when its file is gone, so a
  // failed delete can be found and tried again.
  const removed: string[] = [];
  for (const d of rider.kycDocuments) if (await removeKycFile(d.fileUrl)) removed.push(d.id);

  const openCases = await prisma.$transaction(async (tx) => {
    await tx.riderKycDocument.deleteMany({ where: { id: { in: removed } } });
    await eraseBugReports(tx, rider.userId);
    const open = await eraseRiderTraces(tx, riderId, rider.user);
    await tx.riderBirthDate.deleteMany({ where: { riderId } });
    await tx.riderEmergencyContact.deleteMany({ where: { riderId } });
    await tx.riderPreferences.deleteMany({ where: { riderId } });
    await tx.riderHeartbeat.deleteMany({ where: { riderId } });
    if (rider.user.phone) await tx.riderApplication.deleteMany({ where: { phone: rider.user.phone } });
    await tx.riderProfile.update({
      where: { id: riderId },
      data: { isOnline: false, approvedAt: null, vehicleNumber: null, expoPushToken: null, dedicatedAskedRestaurantId: null, currentLat: null, currentLng: null },
    });
    await revokeAllSessions(tx, rider.userId, 'account_deleted');
    await tx.user.update({
      where: { id: rider.userId },
      data: { name: DELETED_NAME, phone: null, email: null, avatarUrl: null, deletedAt: rider.user.deletedAt ?? new Date() },
    });
    return open;
  }, { timeout: 30_000 }); // one write per message of a long history
  return { ok: true, filesLeft: rider.kycDocuments.length - removed.length, openCases };
}
