import type { NextRequest } from 'next/server';
import { staffRoute } from '@/server/phone-order-http';
import { PhoneOrderBody, createPhoneOrder, listPhoneOrders } from '@/server/phone-orders';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

export const GET = (req: NextRequest) => staffRoute(req, 'read', 120, async (staff) => ({ rows: await listPhoneOrders(staff) }));

export const POST = (req: NextRequest) =>
  staffRoute(req, 'write', 30, async (staff, sent) => {
    const body = parseOrJsonError(PhoneOrderBody, sent);
    return body instanceof Response ? body : Response.json({ phoneOrder: await createPhoneOrder(staff, body) }, { status: 201 });
  });
