import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { linkRoute } from '@/server/phone-order-http';
import { payVerify } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

const SHAPE = { providerOrderId: z.string().min(1).max(100), providerPaymentId: z.string().max(100).optional(), signature: z.string().max(200).optional() };

/** Only "ok" means paid. Anything else sends the customer back to the page of their link, which keeps asking. */
export const POST = (req: NextRequest) =>
  linkRoute(req, 'verify', 20, SHAPE, async ({ t, ...payment }) => {
    const state = await payVerify(t, payment);
    if (state === 'PAID') return { ok: true };
    if (state === 'REFUNDING') return Response.json({ ok: false, reason: 'refunding', error: 'This order can no longer be made. Your money is being sent back.' }, { status: 409 });
    return Response.json({ ok: false, pending: true, error: 'Your payment is still being confirmed.' }, { status: 202 });
  });
