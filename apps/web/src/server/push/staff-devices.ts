/**
 * Pushes to phones with the Flavrly Admin app, through Expo like the rider app's (server/rider-push.ts).
 * webpush.ts calls this for every alert, so whatever reaches a staff browser reaches the phone too.
 *
 * A phone belongs to one sign-in of the app (UserSession): once that is ended, by the person or by an admin, or the
 * account is suspended, nothing is sent any more and the row goes.
 */
import { Translator } from '@/i18n/translate';
import serverTe from '@/i18n/te/server.json';
import { log } from '../log';
import { prisma } from '../db';
import { ADMIN_APP_ROLES } from '../sessions';
import type { PushPayload } from './webpush';

export const ALERT_KINDS = ['order', 'late', 'sos', 'booking', 'approval', 'other'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
/** Sounds of a new order the app can play; each is its own channel there, `orders_<sound>`. */
export const ORDER_SOUNDS = ['alarm', 'bell', 'siren'] as const;
const CHANNEL: Record<Exclude<AlertKind, 'order'>, string> = { late: 'late', sos: 'sos', booking: 'bookings', approval: 'approvals', other: 'other' };

const te = new Translator(serverTe, {
  'New order {0}': 'కొత్త ఆర్డర్ {0}',
  'SOS: a rider needs help': 'SOS: ఒక రైడర్‌కు సహాయం కావాలి',
  'Open the alert and call the rider now.': 'అలర్ట్ తెరిచి, రైడర్‌కు ఇప్పుడే కాల్ చేయండి.',
  'Open the app to see it.': 'చూడటానికి యాప్ తెరవండి.',
  'A payment needs attention': 'ఒక పేమెంట్‌ను చూడాలి',
  'No rider available: {0}': 'రైడర్ అందుబాటులో లేరు: {0}',
  'Food is ready but no rider can take it now. Deliver it yourself, or call the customer.': 'ఫుడ్ రెడీగా ఉంది, కానీ ఇప్పుడు తీసుకెళ్లడానికి రైడర్ లేరు. మీరే డెలివరీ చేయండి, లేదా కస్టమర్‌కు కాల్ చేయండి.',
  'Rider did not accept: {0}': 'రైడర్ అంగీకరించలేదు: {0}',
  'No other rider could take it yet. Assign one, or deliver it yourself.': 'ఇంకో రైడర్ ఎవరూ ఇంకా తీసుకోలేదు. ఒకరిని కేటాయించండి, లేదా మీరే డెలివరీ చేయండి.',
  'New rider has not accepted: {0}': 'కొత్త రైడర్ ఇంకా అంగీకరించలేదు: {0}',
  'The order is already out. Call the rider or choose another one.': 'ఆర్డర్ ఇప్పటికే బయలుదేరింది. రైడర్‌కు కాల్ చేయండి, లేదా ఇంకొకరిని ఎంచుకోండి.',
});

const EXPO = 'https://exp.host/--/api/v2/push/';
/** The phone asks every 10 to 15 s while its order watch runs. */
const WATCHED_MS = 45_000;
const RECEIPT_AFTER_MS = 15 * 60_000;
/** Tags whose text is ours word for word. Others can carry a name, an email or an address, and a lock screen is public. */
const SAFE_TEXT = /^(order|booking|rider|unreachable|code-locked|ticket|rider-ticket|incident|rider-delete)-/;

/** What the phone shows, and the key it shares with GET /api/app/admin/alerts so that one order rings once. */
export function staffPush(p: PushPayload) {
  const tag = p.tag ?? '';
  const named = tag.slice(0, tag.indexOf('-'));
  const kind: AlertKind = p.kind ?? (named === 'order' || named === 'sos' || named === 'booking' ? named : 'other');
  const isOrder = kind === 'order' || kind === 'late';
  return {
    kind,
    key: kind === 'late' ? tag.replace(/^order-/, 'late-') : tag,
    path: isOrder ? `/admin/orders/${tag.slice('order-'.length)}` : (p.url ?? '/'),
    title: kind === 'sos' ? 'SOS: a rider needs help' : p.title,
    body: kind === 'sos' ? 'Open the alert and call the rider now.' : SAFE_TEXT.test(tag) ? p.body : 'Open the app to see it.',
  };
}

interface ExpoResult { status?: string; id?: string; message?: string; details?: { error?: string } }
async function expo<T>(path: 'send' | 'getReceipts', body: unknown): Promise<T | undefined> {
  const res = await fetch(EXPO + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`expo ${path} answered ${res.status}`);
  return ((await res.json()) as { data?: T }).data;
}

/** Number of phones for which Expo took the push. Never throws. */
export async function sendToStaffDevices(userId: string, payload: PushPayload, now = Date.now()): Promise<number> {
  try {
    const rows = await prisma.staffDevice.findMany({
      where: { userId },
      include: { session: { select: { revokedAt: true } }, user: { select: { role: true, suspendedAt: true, deletedAt: true } } },
    });
    if (rows.length === 0) return 0;
    const live = (d: (typeof rows)[number]) => !d.session.revokedAt && !d.user.suspendedAt && !d.user.deletedAt && ADMIN_APP_ROLES.includes(d.user.role);
    const dead = rows.filter((d) => !live(d)).map((d) => d.id);

    const { kind, key, path, title, body } = staffPush(payload);
    const due = rows.filter((d) => live(d) && !d.off.includes(kind) && !(kind !== 'other' && d.watchedAt && now - +d.watchedAt < WATCHED_MS));
    const tickets = due.length
      ? await expo<ExpoResult[]>('send', due.map((d) => ({
          to: d.token,
          title: d.lang === 'te' ? te.text(title) : title,
          body: d.lang === 'te' ? te.text(body) : body,
          data: { key, kind, path },
          ...(key ? { tag: key } : {}),
          channelId: kind === 'order' ? `orders_${d.sound}` : CHANNEL[kind],
          priority: 'high',
          sound: 'default',
          // An alarm for an order of yesterday helps nobody.
          ttl: 3600,
        }))).catch((e) => void log.error({ err: (e as Error).message }, 'staff phone push failed'))
      : [];

    let sent = 0;
    const failed = (r: ExpoResult | undefined, id: string) => {
      if (r?.status !== 'error') return;
      if (r.details?.error === 'DeviceNotRegistered') dead.push(id);
      else log.error({ reason: r.details?.error ?? r.message }, 'expo rejected a staff push');
    };
    due.forEach((d, i) => {
      if (tickets?.[i]?.status === 'ok') sent++;
      failed(tickets?.[i], d.id);
    });

    // Google's own answer comes later, in the receipt of the push before this one.
    const old = due.filter((d) => d.ticketId && d.ticketAt && now - +d.ticketAt > RECEIPT_AFTER_MS);
    if (old.length) {
      const receipts = await expo<Record<string, ExpoResult>>('getReceipts', { ids: old.map((d) => d.ticketId) }).catch(() => undefined);
      old.forEach((d) => failed(receipts?.[d.ticketId!], d.id));
    }
    await Promise.all(due.map((d, i) => {
      const id = tickets?.[i]?.id;
      // A ticket that is still too young for its receipt stays, or a busy evening would never read one.
      return id && (!d.ticketId || old.includes(d)) ? prisma.staffDevice.updateMany({ where: { id: d.id }, data: { ticketId: id, ticketAt: new Date(now) } }) : null;
    }));
    if (dead.length) await prisma.staffDevice.deleteMany({ where: { id: { in: dead } } });
    return sent;
  } catch (e) {
    log.error({ err: (e as Error).message, userId }, 'staff phone push failed');
    return 0;
  }
}
