import { z } from 'zod';
import { audit } from '@/server/audit';
import { checkTestPayment, confirmTestPayment, refundTestPayment } from '@/server/razorpay/test-mode';
import { readBody, withTestMode } from '@/server/razorpay/test-mode-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('check') }),
  z.object({ action: z.literal('confirm'), paymentId: z.string().min(1).max(64), signature: z.string().min(1).max(256) }),
  z.object({ action: z.literal('refund'), amountPaise: z.number().int().min(100) }),
]);

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  withTestMode(req, async ({ restaurantId, userId }) => {
    const { id } = await params;
    const b = await readBody(req, Body);
    if (b.action === 'check') return checkTestPayment(restaurantId, id);
    if (b.action === 'confirm') return confirmTestPayment(restaurantId, id, b.paymentId, b.signature);
    const after = await refundTestPayment(restaurantId, id, b.amountPaise);
    await audit('razorpay.test.refund', { actorId: userId, restaurantId, entityType: 'RazorpayTestPayment', entityId: id, after: { amountPaise: b.amountPaise, status: after.refundStatus } });
    return after;
  });
