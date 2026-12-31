import type { NextRequest } from 'next/server';
import { staffRoute } from '@/server/phone-order-http';
import { cancelPhoneOrder } from '@/server/phone-orders';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  staffRoute(req, 'write', 30, async (staff) => ({ phoneOrder: await cancelPhoneOrder(staff, (await params).id) }));
