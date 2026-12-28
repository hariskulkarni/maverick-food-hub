import { z } from 'zod';
import { startTestPayment } from '@/server/razorpay/test-mode';
import { readBody, withTestMode } from '@/server/razorpay/test-mode-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(['CHECKOUT', 'LINK']), amountPaise: z.number().int().min(100).max(1_000_000) });

export const POST = (req: Request) =>
  withTestMode(req, async ({ restaurantId, userId }) => {
    const { kind, amountPaise } = await readBody(req, Body);
    return startTestPayment(restaurantId, kind, amountPaise, userId);
  });
