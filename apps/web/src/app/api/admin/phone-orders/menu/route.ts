import type { NextRequest } from 'next/server';
import { staffRoute } from '@/server/phone-order-http';
import { phoneMenu } from '@/server/phone-orders';

export const dynamic = 'force-dynamic';

export const GET = (req: NextRequest) => staffRoute(req, 'read', 120, (staff) => phoneMenu(staff, new URL(req.url).searchParams.get('branchId') ?? ''));
