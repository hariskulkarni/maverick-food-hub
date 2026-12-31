import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { staffRoute } from '@/server/phone-order-http';
import { markPhoneOrderSent } from '@/server/phone-orders';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  staffRoute(req, 'write', 30, async (staff, sent) => {
    const body = parseOrJsonError(z.object({ channel: z.enum(['WHATSAPP', 'SMS', 'COPY']) }), sent);
    return body instanceof Response ? body : { phoneOrder: await markPhoneOrderSent(staff, (await params).id, body.channel) };
  });
