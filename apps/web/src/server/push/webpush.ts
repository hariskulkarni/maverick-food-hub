import webpush from 'web-push';
import { prisma } from '@/server/db';
import { sendToStaffDevices } from './staff-devices';

// The server POSTs to these addresses, so only the browsers' own push services are accepted.
const PUSH_HOST = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export function isPushService(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.port && PUSH_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

export type PushPayload = { title: string; body: string; url?: string; tag?: string; /** For the admin app, when the tag does not say it. */ kind?: 'late' };

function configure(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  webpush.setVapidDetails(subject, pub, priv);
  return true;
}

/** Fan a notification out to every browser of a user, and to their phone with the admin app.
 *  `sent` = devices whose push service accepted it (0 when push is not configured). */
export async function sendWebPush(userId: string, payload: PushPayload): Promise<{ sent: number }> {
  const [phones, browsers] = await Promise.all([sendToStaffDevices(userId, payload), sendToBrowsers(userId, payload)]);
  return { sent: phones + browsers.sent };
}

/** Prunes dead (404/410) endpoints. */
async function sendToBrowsers(userId: string, payload: PushPayload): Promise<{ sent: number }> {
  if (!configure()) return { sent: 0 };
  const subs = (await prisma.webPushSubscription.findMany({ where: { userId } })).filter((s) => isPushService(s.endpoint));
  if (subs.length === 0) return { sent: 0 };
  const body = JSON.stringify(payload);
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.endpoint);
        else console.error('[webpush] send failed', code, (e as Error).message);
      }
    })
  );
  if (dead.length) await prisma.webPushSubscription.deleteMany({ where: { endpoint: { in: dead } } });
  return { sent };
}
