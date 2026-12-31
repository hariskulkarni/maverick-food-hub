import type { NextRequest } from 'next/server';
import { linkRoute } from '@/server/phone-order-http';
import { payView } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest) => linkRoute(req, 'view', 60, {}, ({ t }) => payView(t));
