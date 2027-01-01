/**
 * POST /api/rider/push-token
 *
 * The native rider app registers its Expo push token here, on launch and after
 * login. Stored on RiderProfile.expoPushToken; the order-ready hook reads it to
 * ping online riders about new pool orders.
 *
 * Body: { token: string, language?: 'en' | 'te' }. The language of the app, for the text of pushes. App
 * 1.2.1 does not send it and keeps what is stored. An unknown language never stops the registration.
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ token: z.string().min(1).max(256), language: z.enum(['en', 'te']).optional().catch(undefined) });

export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'token is required' }, { status: 400 });
  const { token, language } = parsed.data;
  // P2-20: a device token belongs to exactly one rider — when a phone changes
  // hands (or a rider re-logs on a shared device) detach it from every other
  // profile so pings never reach the previous rider.
  await prisma.$transaction([
    prisma.riderProfile.updateMany({
      where: { expoPushToken: token, NOT: { userId: session.user.id } },
      data: { expoPushToken: null },
    }),
    prisma.riderProfile.update({
      where: { userId: session.user.id },
      data: {
        expoPushToken: token,
        ...(language ? { preferences: { upsert: { create: { preferredLanguage: language }, update: { preferredLanguage: language } } } } : {}),
      },
    }),
  ]);
  return Response.json({ ok: true });
}
