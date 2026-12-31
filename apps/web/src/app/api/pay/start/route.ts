import type { NextRequest } from 'next/server';
import { linkRoute } from '@/server/phone-order-http';
import { payStart } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest) => linkRoute(req, 'start', 10, {}, async ({ t }) => ({ payment: await payStart(t) }));
