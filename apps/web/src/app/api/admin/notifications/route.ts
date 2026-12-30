import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { tenantAdminOrError } from '@/server/tenancy';
import { badFilter } from '@/server/http/bad-filter';
import { NotificationChannel, NotificationStatus } from '@prisma/client';

/**
 * Recent NotificationLog entries sent on behalf of this restaurant. Rows
 * written before NotificationLog.restaurantId existed are not shown, nor are the
 * copies of an alert that went to Flavrly's own super admins.
 *
 * Filters (all optional):
 *   - channel:  SMS | WHATSAPP | EMAIL | PUSH
 *   - status:   QUEUED | SENT | FAILED
 *   - q:        substring search on `to`, `subject`, or `body`
 *   - limit:    1..200 (default 50)
 */
export async function GET(req: NextRequest) {
  // Admin-only (kitchen UI never calls this) — membership-role gate.
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const url = new URL(req.url);
  const bad = badFilter(url.searchParams, [], { channel: NotificationChannel, status: NotificationStatus });
  if (bad) return bad;
  const channel = url.searchParams.get('channel') || undefined;
  const status  = url.searchParams.get('status')  || undefined;
  const q       = url.searchParams.get('q')       || undefined;
  const limit   = Math.min(Math.max(parseInt(url.searchParams.get('limit') ?? '50', 10) || 50, 1), 200);

  const superAdmins = await prisma.user.findMany({ where: { role: 'SUPER_ADMIN' }, select: { email: true, phone: true } });
  const platformContacts = superAdmins.flatMap((u) => [u.email, u.phone]).filter((v): v is string => !!v);

  const logs = await prisma.notificationLog.findMany({
    where: {
      // The restaurant the message was sent for, not "any message to a person who
      // once ordered here": that showed other restaurants' messages.
      restaurantId: restaurant.id,
      NOT: { to: { in: platformContacts } },
      ...(channel ? { channel: channel as any } : {}),
      ...(status  ? { status:  status  as any } : {}),
      ...(q ? {
        // H6: no substring search over `body` — it let an admin probe for live
        // OTP codes. Search is limited to recipient and subject.
        OR: [
          { to:      { contains: q, mode: 'insensitive' } },
          { subject: { contains: q, mode: 'insensitive' } }
        ]
      } : {})
    },
    select: {
      id: true, channel: true, status: true, to: true, subject: true, body: true, template: true, error: true, sentAt: true, createdAt: true,
      user: { select: { id: true, name: true, email: true, phone: true, role: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit
  });

  // A delivery code is between the customer and the rider.
  return Response.json(logs.map((l) => (l.template?.includes('otp') ? { ...l, body: l.body.replace(/\b\d{4,8}\b/g, '••••') } : l)));
}
