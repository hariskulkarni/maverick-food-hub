import type { NextRequest } from 'next/server';
import { linkRoute } from '@/server/phone-order-http';
import { payNotMine } from '@/server/phone-order-pay';

export const dynamic = 'force-dynamic';

export const POST = (req: NextRequest) => linkRoute(req, 'write', 20, {}, async ({ t }) => {
  await payNotMine(t);
  return { ok: true };
});
