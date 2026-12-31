import type { NextRequest } from 'next/server';
import { staffRoute } from '@/server/phone-order-http';
import { PhoneQuoteBody, quotePhoneOrder } from '@/server/phone-orders';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest) =>
  staffRoute(req, 'quote', 120, async (staff, sent) => {
    const body = parseOrJsonError(PhoneQuoteBody, sent);
    return body instanceof Response ? body : quotePhoneOrder(staff, body);
  });
