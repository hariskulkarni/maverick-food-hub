/**
 * The live/test payment switch of the whole platform (server/payments/mode.ts).
 *
 *   GET          → { mode, restaurants: what each active restaurant can take in each mode, and its open orders }
 *   PUT { mode } → switch; audited with before and after
 *
 * SUPER_ADMIN with a 2FA (TOTP) session only. The middleware refuses cross-origin writes. No key ever leaves here.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { PLATFORM_RESTAURANT_ID } from '@/server/2fa';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { clientIp, rateLimit } from '@/server/http/rate-limit';
import { parseJsonBody } from '@/server/http/validate';
import { superAdmin2faSession } from '@/server/observability/access';
import { checkoutGateway } from '@/server/payments';
import { paymentMode, setPaymentMode } from '@/server/payments/mode';
import { PAYABLE_STATUSES } from '@/server/payments/razorpay-reconcile';
import { ACTIVE_BOARD_STATUSES } from '@/server/staff-orders';

export const dynamic = 'force-dynamic';

export interface PaymentModeState {
  mode: 'live' | 'test';
  restaurants: { id: string; name: string; liveReady: boolean; testReady: boolean; openLive: number; openTest: number }[];
}

const Body = z.object({ mode: z.enum(['live', 'test']) });

async function gate() {
  const r = await superAdmin2faSession();
  if ('ok' in r) return r.ok;
  if (r.deny === 'unauthenticated') return unauthenticated();
  if (r.deny === '2fa') return forbidden('To see or change the payment mode, sign in with Google Authenticator (2FA).');
  return forbidden('Only a platform super admin can change the payment mode.');
}

export async function GET() {
  const g = await gate();
  if (g instanceof Response) return g;
  const [mode, restaurants, open] = await Promise.all([
    paymentMode(),
    prisma.restaurant.findMany({
      where: { status: 'ACTIVE', deletedAt: null, id: { not: PLATFORM_RESTAURANT_ID } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, branches: { select: { id: true } } },
    }),
    prisma.order.groupBy({ by: ['branchId', 'isTest'], where: { status: { in: [...PAYABLE_STATUSES, ...ACTIVE_BOARD_STATUSES] } }, _count: { _all: true } }),
  ]);
  const rows: PaymentModeState['restaurants'] = [];
  for (const { branches, ...r } of restaurants) {
    const count = (isTest: boolean) => open.reduce((n, o) => (o.isTest === isTest && branches.some((b) => b.id === o.branchId) ? n + o._count._all : n), 0);
    rows.push({
      ...r,
      liveReady: (await checkoutGateway(r.id, false)) !== null,
      testReady: (await checkoutGateway(r.id, true)) !== null,
      openLive: count(false),
      openTest: count(true),
    });
  }
  return Response.json({ mode, restaurants: rows } satisfies PaymentModeState, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PUT(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'platform-payment-mode', limit: 10, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const g = await gate();
  if (g instanceof Response) return g;
  const parsed = await parseJsonBody(req, Body);
  if (!parsed.ok) return parsed.response;
  const { mode } = parsed.data;
  const { before } = await setPaymentMode(mode, g.userId);
  await audit('platform.payment_mode.update', {
    actorId: g.userId,
    actorRole: 'SUPER_ADMIN',
    entityType: 'SiteContent',
    entityId: 'payment-mode',
    before: { mode: before },
    after: { mode },
    ipAddress: clientIp(req),
    userAgent: req.headers.get('user-agent'),
  });
  return Response.json({ mode });
}
