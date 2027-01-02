/** What customers find right now at a branch: open, paused, outside opening hours, or switched off. */
import { prisma } from './db';
import { branchOrdering, isPaused, pausedMessage, STAFF_BRANCH_ORDER } from './branch-pause';
import { isBranchOpenAt, type OperatingHoursRow } from './operating-hours';
import { formatIst, istDayKey } from '@/lib/ist';

export interface BranchState { state: 'open' | 'paused' | 'closed' | 'off'; label: string }

export async function branchState(branch: { id: string; isActive: boolean; hours: OperatingHoursRow[] }, now: Date = new Date()): Promise<BranchState> {
  const ordering = await branchOrdering(branch);
  if (!ordering.open) {
    if (!ordering.paused) return { state: 'off', label: 'Not taking orders (switched off in Settings)' };
    if (!ordering.until) return { state: 'paused', label: 'Paused until you resume' };
    const sameDay = istDayKey(ordering.until) === istDayKey(now);
    return { state: 'paused', label: `Paused until ${formatIst(ordering.until, sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' })}` };
  }
  const hours = isBranchOpenAt(branch.hours, now);
  return { state: hours.isOpen ? 'open' : 'closed', label: hours.label };
}

/** Every branch of a restaurant with its pause, for the screens that pause and resume. `customerSees` only while paused. */
export async function branchControls(restaurantId: string) {
  const branches = await prisma.branch.findMany({
    where: { restaurantId },
    orderBy: STAFF_BRANCH_ORDER,
    select: { id: true, name: true, isActive: true, hours: { select: { dayOfWeek: true, openMin: true, closeMin: true } } },
  });
  return Promise.all(branches.map(async (b) => {
    const pause = await isPaused(b.id);
    return {
      id: b.id,
      name: b.name,
      ...(await branchState(b)),
      paused: pause.paused,
      reason: pause.reason ?? null,
      until: pause.until ?? null,
      customerSees: pause.paused ? pausedMessage(pause.until) : null,
    };
  }));
}
