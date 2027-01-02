/** One order with everything its own page shows, for the website and the staff app. */
import { prisma } from './db';
import { findFeedbackByOrder, visibleForRole } from './feedback';
import { STAFF_USER_SELECT } from './staff-orders';

/** Null unless the order is at one of `branchIds`. Feedback without the delivery rating and the tags about the rider. */
export async function loadAdminOrderDetail(id: string, branchIds: string[]) {
  const order = await prisma.order.findFirst({
    where: { id, branchId: { in: branchIds } },
    include: {
      customer: { select: STAFF_USER_SELECT },
      phoneOrder: { select: { callerName: true } },
      items: true,
      address: true,
      branch: true,
      payments: true,
      statusEvents: { orderBy: { createdAt: 'asc' } },
      assignment: { include: { rider: { include: { user: { select: STAFF_USER_SELECT } } } } },
      reservation: { select: { table: { select: { name: true } } } },
    }
  });
  if (!order) return null;
  const feedback = await findFeedbackByOrder(id);
  return { order, feedback: feedback ? visibleForRole(feedback, 'ADMIN') : null };
}
