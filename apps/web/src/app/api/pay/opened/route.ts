import type { NextRequest } from 'next/server';
import { linkRoute } from '@/server/phone-order-http';
import { payOpened } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest) => linkRoute(req, 'write', 20, {}, async ({ t }) => {
  await payOpened(t);
  return { ok: true };
});
