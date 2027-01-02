/**
 * Branch-pause helpers — no schema change.
 *
 * Pause state is implemented by:
 *   1. Flipping Branch.isActive = false (existing column).
 *   2. Recording a sidecar Job row of type 'BRANCH_PAUSE' whose `runAt` is the
 *      auto-unpause time and whose `payload` carries { branchId, reason }.
 *
 * "Until I resume" pauses are stored with runAt set far in the future
 * (year 9999). A pause ends when `runAt` passes: `isPaused()` reopens the branch
 * on the first read after that, and `sweepExpiredPauses()` (cron, every minute)
 * reopens the rest. A pause that ended more than a day ago reopens nothing: the branch may have
 * been switched off in Settings since then.
 */
import { prisma } from './db';
import { log } from './log';
import type { Prisma } from '@prisma/client';
import { formatIst, istDayKey } from '@/lib/ist';
import { changed } from './changes';

export const BRANCH_PAUSE = 'BRANCH_PAUSE';

// JobStatus literals — kept inline so this file compiles even when the local
// generated Prisma client is stale relative to the schema.
const JobStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED'
} as const;

// The Job model lives in schema.prisma. Narrowed via a cast because we must
// not modify the schema in this branch.
type JobRow = {
  id: string;
  type: string;
  payload: unknown;
  status: keyof typeof JobStatus;
  runAt: Date;
  createdAt: Date;
};
type JobDelegate = {
  create: (args: any) => Promise<JobRow>;
  findMany: (args: any) => Promise<JobRow[]>;
  findFirst: (args: any) => Promise<JobRow | null>;
  update: (args: any) => Promise<JobRow>;
  updateMany: (args: any) => Promise<{ count: number }>;
};
const jobs = (prisma as unknown as { job: JobDelegate }).job;

// Sentinel used for "until manually resumed" pauses.
const FAR_FUTURE = new Date('9999-12-31T00:00:00.000Z');

/** Older than this, an ended pause no longer says why the branch is closed. */
const STALE_MS = 24 * 3_600_000;

function branchIdFilter(branchId: string) {
  return {
    type: BRANCH_PAUSE,
    status: JobStatus.PENDING,
    payload: { path: ['branchId'], equals: branchId }
  };
}

/** Settings turned the branch on or off: no earlier pause may change that later. Call before updating the branch. */
export async function cancelPendingPauses(tx: Prisma.TransactionClient, branchId: string): Promise<void> {
  await (tx as unknown as { job: JobDelegate }).job.updateMany({ where: branchIdFilter(branchId), data: { status: JobStatus.CANCELLED } });
}

export async function pauseBranch(branchId: string, minutes: number | null, reason?: string) {
  const runAt = minutes == null ? FAR_FUTURE : new Date(Date.now() + minutes * 60_000);

  // Cancel any older pending pause jobs for this branch — only one active at a time.
  await jobs.updateMany({
    where: branchIdFilter(branchId),
    data: { status: JobStatus.CANCELLED }
  });

  const created = await jobs.create({
    data: {
      type: BRANCH_PAUSE,
      status: JobStatus.PENDING,
      runAt,
      payload: { branchId, reason: reason ?? null, indefinite: minutes == null }
    }
  });

  await prisma.branch.update({ where: { id: branchId }, data: { isActive: false } });
  changed('orders', { branchId });

  return created;
}

export async function unpauseBranch(branchId: string) {
  await jobs.updateMany({
    where: branchIdFilter(branchId),
    data: { status: JobStatus.CANCELLED }
  });
  await prisma.branch.update({ where: { id: branchId }, data: { isActive: true } });
  changed('orders', { branchId });
}

export async function isPaused(branchId: string): Promise<{ paused: boolean; reason?: string; until?: Date; indefinite?: boolean }> {
  const job = await jobs.findFirst({
    where: branchIdFilter(branchId),
    orderBy: { createdAt: 'desc' }
  });

  if (!job) return { paused: false };
  if (job.runAt.getTime() <= Date.now()) {
    await reopenAfterPause(job, branchId);
    return { paused: false };
  }

  const payload = (job.payload ?? {}) as { reason?: string | null; indefinite?: boolean };
  const indefinite = !!payload.indefinite || job.runAt.getTime() === FAR_FUTURE.getTime();

  return {
    paused: true,
    reason: payload.reason ?? undefined,
    until: indefinite ? undefined : job.runAt,
    indefinite
  };
}

/**
 * End one expired pause; true when it reopened the branch. Claiming the job row and opening the branch commit together, and a new pause
 * cancels this row first, so an old pause can never reopen a branch that was just paused again.
 */
async function reopenAfterPause(job: Pick<JobRow, 'id' | 'runAt'>, branchId: string): Promise<boolean> {
  const stale = Date.now() - job.runAt.getTime() > STALE_MS;
  return prisma.$transaction(async (tx) => {
    const claimed = await (tx as unknown as { job: JobDelegate }).job.updateMany({
      where: { id: job.id, status: JobStatus.PENDING, runAt: { lte: new Date() } },
      data: { status: JobStatus.COMPLETED }
    });
    if (claimed.count === 0) return false;
    if (stale) {
      log.warn({ branchId }, 'branch pause ended over a day ago: branch left as it is');
      return false;
    }
    await tx.branch.updateMany({ where: { id: branchId }, data: { isActive: true } });
    return true;
  });
}

/** Can this branch take a new order now? `message` is for the customer. */
export async function branchOrdering(branch: { id: string; isActive: boolean }): Promise<{ open: true } | { open: false; paused: boolean; until?: Date; message: string }> {
  if (branch.isActive) return { open: true };
  const pause = await isPaused(branch.id);
  if (pause.paused) return { open: false, paused: true, until: pause.until, message: pausedMessage(pause.until) };
  // Reading the pause may have just reopened the branch.
  const now = await prisma.branch.findUnique({ where: { id: branch.id }, select: { isActive: true } });
  return now?.isActive ? { open: true } : { open: false, paused: false, message: 'This restaurant is not taking orders right now.' };
}

/** "This restaurant has paused orders. Back at 7:30 pm." (IST; the day is added when it is not today). */
export function pausedMessage(until?: Date): string {
  if (!until) return 'This restaurant has paused orders for now. Please check back later.';
  const sameDay = istDayKey(until) === istDayKey();
  return `This restaurant has paused orders. Back at ${formatIst(until, sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' })}.`;
}

/**
 * Background sweep, run by /api/platform/jobs/branch-pause-sweep.
 * Any pending BRANCH_PAUSE job whose runAt has passed flips its branch back on.
 */
export async function sweepExpiredPauses() {
  const expired = await jobs.findMany({
    where: { type: BRANCH_PAUSE, status: JobStatus.PENDING, runAt: { lte: new Date() } }
  });

  let processed = 0;
  let failed = 0;
  for (const j of expired) {
    const { branchId } = (j.payload ?? {}) as { branchId?: string };
    if (!branchId) {
      await jobs.update({ where: { id: j.id }, data: { status: JobStatus.FAILED, lastError: 'Missing branchId in payload' } });
      continue;
    }
    try {
      if (await reopenAfterPause(j, branchId)) {
        processed++;
        changed('orders', { branchId });
      }
    } catch (e) {
      failed++; // the row stays PENDING, so the next run tries again
      log.error({ branchId, err: (e as Error).message }, 'branch pause sweep: branch not reopened');
    }
  }

  return { processed, failed };
}

/**
 * Ordering for "the restaurant's primary branch" on staff surfaces (dashboard,
 * menu editor, combos, reports, imports). Pausing flips Branch.isActive=false,
 * so filtering on isActive made a paused restaurant look like it had no branch.
 * Prefer an active branch, then the oldest — but never drop a paused one.
 */
export const STAFF_BRANCH_ORDER: Prisma.BranchOrderByWithRelationInput[] = [{ isActive: 'desc' }, { createdAt: 'asc' }];
