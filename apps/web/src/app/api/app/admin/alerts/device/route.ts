import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { forbidden, unauthenticated } from '@/server/api-auth';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { ALERT_KINDS, ORDER_SOUNDS } from '@/server/push/staff-devices';
import { ADMIN_APP_CLIENT, ADMIN_APP_ROLES } from '@/server/sessions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  token: z.string().max(256).regex(/^Expo(nent)?PushToken\[[\w-]+\]$/),
  platform: z.literal('android'),
  appVersion: z.string().max(40).optional(),
  lang: z.enum(['en', 'te']).default('en'),
  sound: z.enum(ORDER_SOUNDS).default('alarm'),
  off: z.array(z.enum(ALERT_KINDS)).max(ALERT_KINDS.length).default([]),
  /** The order watch is on. False ends the time in which pushes are left to it. */
  watching: z.boolean().default(false),
});

/** The app's own sign-in: the phone is tied to it, and stops getting pushes with it. */
async function appSession() {
  const session = await auth();
  if (!session?.user) return unauthenticated();
  const ok = session.sid && ADMIN_APP_ROLES.includes(session.user.role)
    && (await prisma.userSession.findFirst({ where: { id: session.sid, userId: session.user.id, client: ADMIN_APP_CLIENT, revokedAt: null }, select: { id: true } }));
  return ok ? { userId: session.user.id, sessionId: ok.id } : forbidden('Only the Flavrly Admin app can do this.');
}

/** Register this phone for pushes, or update its language, sound and switches. */
export async function POST(req: NextRequest) {
  const who = await appSession();
  if (who instanceof Response) return who;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'This phone could not be registered for alerts.' }, { status: 400 });
  const { token, watching, ...rest } = parsed.data;
  const data = { ...who, ...rest, lastSeenAt: new Date(), ...(watching ? {} : { watchedAt: null }) };
  // One phone per account (sessions.ts). A token that changes hands goes to the account that is signed in now.
  const [, device] = await prisma.$transaction([
    prisma.staffDevice.deleteMany({ where: { userId: who.userId, token: { not: token } } }),
    prisma.staffDevice.upsert({ where: { token }, create: { token, ...data }, update: data, select: { id: true } }),
  ]);
  return Response.json({ id: device.id }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Before signing out. */
export async function DELETE() {
  const who = await appSession();
  if (who instanceof Response) return who;
  await prisma.staffDevice.deleteMany({ where: { userId: who.userId } });
  return Response.json({ ok: true });
}
