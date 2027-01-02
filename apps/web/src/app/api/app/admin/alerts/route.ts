import type { NextRequest } from 'next/server';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { can } from '@/server/permissions';
import { ADMIN_APP_CLIENT, appSessionEnd } from '@/server/sessions';
import { loadAlertFeed } from '@/server/push/alert-feed';
import { accessibleOrderScope } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAY_MS = 24 * 3_600_000;
/** A booking saved just before the last answer may not have been visible in it. */
const OVERLAP_MS = 30_000;

/**
 * GET /api/app/admin/alerts?since=<now of the last answer>&device=<id from /device>
 * The order watch of the admin app asks this every 10 to 15 seconds. A restaurant admin gets their own branches,
 * platform staff what their role covers. `?waiting=1` adds the numbers on the tabs, by the rule of the screens behind
 * them: every unanswered order, also one too old to ring for.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  const user = session?.user;
  if (!user) return unauthenticated();
  const platform = can(user.role, 'platform:view');
  // Kitchen logins have their own screen and no admin app.
  const scope = user.role === 'ADMIN' ? await accessibleOrderScope({ adminOnly: true }) : null;
  if (!platform && !scope) return forbidden('This account gets no order alerts.');

  const now = new Date();
  const params = new URL(req.url).searchParams;
  const asked = Date.parse(params.get('since') ?? '');
  const since = new Date(Math.max(Number.isNaN(asked) ? +now : asked - OVERLAP_MS, +now - DAY_MS));
  const alerts = await loadAlertFeed({ role: user.role, scope }, since, now);

  // The watch rings on for days without anybody opening the app, so this is where the person hears that it will stop.
  const own = session.sid ? await prisma.userSession.findUnique({ where: { id: session.sid }, select: { client: true, createdAt: true, signedInAt: true, usedAt: true } }) : null;
  const end = own?.client === ADMIN_APP_CLIENT ? appSessionEnd(own) : null;
  if (end && +end - +now < DAY_MS) alerts.push({ key: `session-${+end}`, kind: 'session', path: '/', at: end.toISOString() });

  const waiting = params.has('waiting') && {
    orders: scope ? await prisma.order.count({ where: { branchId: { in: scope.branchIds }, status: 'RECEIVED' } }) : 0,
    approvals: can(user.role, 'approvals:review') ? await prisma.approvalRequest.count({ where: { status: 'PENDING' } }) : 0,
  };

  const device = params.get('device');
  if (device) {
    await prisma.staffDevice.updateMany({
      where: { id: device, userId: user.id, OR: [{ watchedAt: null }, { watchedAt: { lt: new Date(+now - 20_000) } }] },
      data: { watchedAt: now, lastSeenAt: now },
    });
  }
  return Response.json({ now: now.toISOString(), alerts, ...(waiting && { waiting }) }, { headers: { 'Cache-Control': 'no-store' } });
}
