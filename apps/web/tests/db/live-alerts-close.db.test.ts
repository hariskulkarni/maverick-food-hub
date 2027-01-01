/** Live ops alerts close themselves when their reason is gone, and stay while the order is still stuck. */
import { beforeAll, expect, it } from 'vitest';
import { runEscalationScan } from '@/server/escalations';
import { makeAccount, prisma, uid, type Account } from './fixtures';

let acc: Account;
beforeAll(async () => { acc = await makeAccount(); });

async function alerted(status: string, type: string, alert = 'OPEN') {
  const order = await prisma.order.create({
    data: { code: `LA-${uid()}`, branchId: acc.branch.id, customerId: acc.customer.id, status: status as never, paymentMethod: 'COD', subtotal: 10, total: 10 },
  });
  return prisma.orderEscalation.create({ data: { orderId: order.id, type: type as never, severity: 'HIGH', status: alert as never, message: 'x' } });
}

it.each([
  ['PAYMENT_PENDING', 'PAYMENT_WEBHOOK_DELAY', 'PAYMENT_FAILED'],
  ['RECEIVED', 'ORDER_NOT_ACCEPTED', 'ACCEPTED'],
  ['PREPARING', 'KITCHEN_DELAY', 'READY'],
  ['READY', 'NO_RIDER_AVAILABLE', 'RIDER_ASSIGNED'],
  ['OUT_FOR_DELIVERY', 'RIDER_NOT_MOVING', 'DELIVERED'],
])('%s: %s stays, then closes at %s', async (stuck, type, moved) => {
  const still = await alerted(stuck, type);
  const gone = await alerted(moved, type);
  const claimed = await alerted('CANCELLED_BY_ADMIN', type, 'ACKNOWLEDGED');
  const byHand = await alerted('CANCELLED_BY_ADMIN', 'CUSTOMER_UNREACHABLE');
  await runEscalationScan();
  const now = async (e: { id: string }) => (await prisma.orderEscalation.findUniqueOrThrow({ where: { id: e.id } })).status;
  expect([await now(still), await now(gone), await now(claimed), await now(byHand)]).toEqual(['OPEN', 'RESOLVED', 'RESOLVED', 'OPEN']);
});
