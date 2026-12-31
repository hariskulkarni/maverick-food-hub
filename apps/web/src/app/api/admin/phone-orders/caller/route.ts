import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { staffRoute } from '@/server/phone-order-http';
import { lookupCaller } from '@/server/phone-orders';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

// POST, so the number is in no URL. The limit keeps one account from checking lists of numbers.
export const POST = (req: NextRequest) =>
  staffRoute(req, 'caller', 20, async (staff, sent) => {
    const body = parseOrJsonError(z.object({ phone: z.string().max(20) }), sent);
    return body instanceof Response ? body : lookupCaller(staff, body.phone);
  });
