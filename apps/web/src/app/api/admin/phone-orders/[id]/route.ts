import type { NextRequest } from 'next/server';
import { staffRoute } from '@/server/phone-order-http';
import { PhoneOrderBody, phoneOrderDetail, updatePhoneOrder } from '@/server/phone-orders';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const GET = (req: NextRequest, { params }: Ctx) => staffRoute(req, 'read', 120, async (staff) => phoneOrderDetail(staff, (await params).id));

export const PUT = (req: NextRequest, { params }: Ctx) =>
  staffRoute(req, 'write', 30, async (staff, sent) => {
    const body = parseOrJsonError(PhoneOrderBody, sent);
    return body instanceof Response ? body : { phoneOrder: await updatePhoneOrder(staff, (await params).id, body) };
  });
