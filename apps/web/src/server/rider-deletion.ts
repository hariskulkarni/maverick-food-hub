/**
 * Rider account deletion. The rider asks (request → support ticket + staff
 * alert); a super admin completes it once nothing is owed either way.
 *
 * Removed: identity documents and their files, name, phone, email, photo,
 * vehicle number, push token, last location, emergency contacts, applications.
 * Kept without contact details: deliveries, payouts and cash records, which
 * the accounts still need.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { prisma } from './db';
import { isPrivateRef, privateUploadsRoot } from './storage';
import { codCashInHand } from './rider-cod';
import { computeAvailableBalance } from './rider-payments';
import { activeAssignmentCount } from './rider-eligibility';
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
  const [active, cash, owed, openPayouts] = await Promise.all([
    activeAssignmentCount(riderId),
    codCashInHand(prisma, riderId),
    computeAvailableBalance(riderId),
    prisma.riderPayout.count({ where: { riderId, status: { in: ['REQUESTED', 'PROCESSING'] } } }),
  ]);
  const out: string[] = [];
  if (active > 0) out.push(`${active} active ${active === 1 ? 'delivery' : 'deliveries'}`);
  if (cash > 0) out.push(`₹${cash} of collected cash not yet deposited`);
  if (owed > 0) out.push(`₹${owed} of earnings not yet withdrawn`);
  if (openPayouts > 0) out.push(`${openPayouts} ${openPayouts === 1 ? 'payout' : 'payouts'} not yet completed`);
  return out;
}

export type DeleteRiderResult = { ok: true; filesLeft: number } | { ok: false; status: number; error: string };

export async function deleteRiderAccount(riderId: string): Promise<DeleteRiderResult> {
  const rider = await prisma.riderProfile.findUnique({
    where: { id: riderId },
    select: { id: true, userId: true, user: { select: { role: true, phone: true, deletedAt: true } }, kycDocuments: { select: { id: true, fileUrl: true } } },
  });
  if (!rider) return { ok: false, status: 404, error: 'Rider not found.' };
  if (rider.user.role !== 'RIDER') return { ok: false, status: 409, error: 'This account is not a rider account.' };
  const blockers = await deletionBlockers(riderId);
  if (blockers.length > 0) return { ok: false, status: 409, error: `Settle first: ${blockers.join(', ')}.` };

  // Files first. A document row is dropped only when its file is gone, so a
  // failed delete can be found and tried again.
  const removed: string[] = [];
  for (const d of rider.kycDocuments) if (await removeKycFile(d.fileUrl)) removed.push(d.id);

  await prisma.$transaction(async (tx) => {
    await tx.riderKycDocument.deleteMany({ where: { id: { in: removed } } });
    await eraseBugReports(tx, rider.userId);
    await tx.riderEmergencyContact.deleteMany({ where: { riderId } });
    await tx.riderPreferences.deleteMany({ where: { riderId } });
    await tx.riderHeartbeat.deleteMany({ where: { riderId } });
    if (rider.user.phone) await tx.riderApplication.deleteMany({ where: { phone: rider.user.phone } });
    await tx.riderProfile.update({
      where: { id: riderId },
      data: { isOnline: false, approvedAt: null, vehicleNumber: null, expoPushToken: null, currentLat: null, currentLng: null },
    });
    await revokeAllSessions(tx, rider.userId, 'account_deleted');
    await tx.user.update({
      where: { id: rider.userId },
      data: { name: 'Deleted rider', phone: null, email: null, avatarUrl: null, deletedAt: rider.user.deletedAt ?? new Date() },
    });
  });
  return { ok: true, filesLeft: rider.kycDocuments.length - removed.length };
}
