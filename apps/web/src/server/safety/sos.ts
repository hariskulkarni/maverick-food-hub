/**
 * Rider SOS alerting.
 *
 * One "round" tries every channel and appends what really happened to
 * SosAlert.channelOutcomes, so the rider app can say only what is true:
 *   STAFF_PUSH   web push to platform staff (every round)
 *   STAFF_EMAIL / STAFF_SMS   same people, first round, when a provider works
 *   CONTACT_SMS  the rider's own emergency contacts, first round
 * Rounds repeat (safety-alerts job) until somebody acknowledges the alert.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { log } from '../log';
import { notify } from '../notifications';
import { sendSosToEmergencyContacts } from '../notify-templates';
import { platformOpsUsers, pushToStaff } from './staff-alert';

/** Emergency number shown to the rider on every SOS screen (India). */
export const EMERGENCY_NUMBER = '112';
/** An unacknowledged alert is repeated when the last round is older than this. */
export const SOS_REPEAT_MS = 90_000;
/** Longest the rider's request waits for the channels before answering. */
export const SOS_RESPONSE_WAIT_MS = 8_000;
const MAX_STORED_OUTCOMES = 60;
/** Contacts are texted for this many alerts per rider per hour; staff are always alerted. */
const CONTACT_ALERTS_PER_HOUR = 3;

export type SosChannel = 'STAFF_PUSH' | 'STAFF_EMAIL' | 'STAFF_SMS' | 'CONTACT_SMS';
export interface SosChannelOutcome {
  round: number;
  channel: SosChannel;
  /** People the channel tried to reach (0 = nobody configured). */
  targets: number;
  /** People for whom the provider accepted the message. Not proof it was read. */
  sent: number;
  at: string;
}

function readOutcomes(v: unknown): SosChannelOutcome[] {
  return Array.isArray(v) ? (v as SosChannelOutcome[]) : [];
}

/** What the rider app may claim: the best result per audience so far. */
export function sosDelivery(alert: { channelOutcomes: unknown; lastAlertedAt: Date | null; acknowledgedAt: Date | null }) {
  const all = readOutcomes(alert.channelOutcomes);
  const best = (channels: SosChannel[]) => Math.max(0, ...all.filter((o) => channels.includes(o.channel)).map((o) => o.sent));
  return {
    /** False while the first round is still running. */
    attempted: all.length > 0,
    staffReached: best(['STAFF_PUSH', 'STAFF_EMAIL', 'STAFF_SMS']),
    contactsReached: best(['CONTACT_SMS']),
    contactsConfigured: Math.max(0, ...all.filter((o) => o.channel === 'CONTACT_SMS').map((o) => o.targets)),
    acknowledgedAt: alert.acknowledgedAt?.toISOString() ?? null,
    emergencyNumber: EMERGENCY_NUMBER,
  };
}

type SosRow = Parameters<typeof sosDelivery>[0] & {
  id: string;
  assignmentId: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  note: string | null;
  triggeredAt: Date;
  resolvedAt: Date | null;
  resolvedNote: string | null;
};

/** SOS alert as the rider's own app sees it. */
export function serializeRiderSos(a: SosRow) {
  return {
    id: a.id,
    assignmentId: a.assignmentId,
    lat: a.lat,
    lng: a.lng,
    status: a.status,
    note: a.note,
    triggeredAt: a.triggeredAt.toISOString(),
    resolvedAt: a.resolvedAt?.toISOString() ?? null,
    resolvedNote: a.resolvedNote,
    delivery: sosDelivery(a),
  };
}

const okCount = async (sends: Promise<{ ok: boolean } | null | undefined>[]) =>
  (await Promise.allSettled(sends)).filter((r) => r.status === 'fulfilled' && r.value?.ok).length;

/**
 * Run one alert round. Single winner per round (claimed on `alertRounds`), so
 * overlapping job runs never double-send. Never throws.
 */
export async function runSosRound(alertId: string, now: Date = new Date()): Promise<boolean> {
  try {
    const alert = await prisma.sosAlert.findUnique({
      where: { id: alertId },
      include: {
        rider: {
          select: {
            user: { select: { name: true } },
            emergencyContacts: { select: { phone: true } },
            preferences: { select: { emergencyPhone: true } },
          },
        },
      },
    });
    if (!alert || alert.status !== 'ACTIVE' || alert.acknowledgedAt) return false;
    const round = alert.alertRounds + 1;
    const claimed = await prisma.sosAlert.updateMany({
      where: { id: alert.id, status: 'ACTIVE', acknowledgedAt: null, alertRounds: alert.alertRounds },
      data: { alertRounds: round, lastAlertedAt: now },
    });
    if (claimed.count === 0) return false;

    const staff = await platformOpsUsers();
    const name = alert.rider.user.name?.trim() || 'A rider';
    const minutes = Math.round((now.getTime() - alert.triggeredAt.getTime()) / 60_000);
    const title = round === 1 ? `SOS: ${name} needs help` : `SOS still open (${minutes} min): ${name}`;
    const text = `${alert.lat != null ? 'Location shared.' : 'No location.'} Open the alert, acknowledge it and call the rider now.`;
    const at = now.toISOString();

    const work: Promise<SosChannelOutcome>[] = [
      pushToStaff(staff.map((u) => u.id), { title, body: text, url: '/platform/rider-sos', tag: `sos-${alert.id}` }, 'rider.sos.staff').then((r) => ({
        round, channel: 'STAFF_PUSH' as const, targets: r.targets, sent: r.sent, at,
      })),
    ];
    if (round === 1) {
      const link = `${(process.env.NEXTAUTH_URL ?? '').replace(/\/$/, '')}/platform/rider-sos`;
      const emails = staff.filter((u) => u.email);
      const phones = staff.filter((u) => u.phone);
      const contacts = new Set(
        [...alert.rider.emergencyContacts.map((c) => c.phone), alert.rider.preferences?.emergencyPhone].map((p) => p?.trim()).filter(Boolean),
      );
      // Opening and closing alerts in a loop must not text the same people endlessly.
      const recent = await prisma.sosAlert
        .count({ where: { riderId: alert.riderId, triggeredAt: { gt: new Date(now.getTime() - 3_600_000) } } })
        .catch(() => 0);
      const contactTexts = recent > CONTACT_ALERTS_PER_HOUR ? Promise.resolve({ sent: 0 }) : sendSosToEmergencyContacts(alert.id);
      work.push(
        okCount(emails.map((u) => notify.email({ to: u.email!, userId: u.id, subject: title, body: `${text}\n${link}`, template: 'rider.sos.staff' }))).then((sent) => ({
          round, channel: 'STAFF_EMAIL' as const, targets: emails.length, sent, at,
        })),
        okCount(phones.map((u) => notify.sms({ to: u.phone!, userId: u.id, body: `${title}. ${link}`, template: 'rider.sos.staff' }))).then((sent) => ({
          round, channel: 'STAFF_SMS' as const, targets: phones.length, sent, at,
        })),
        contactTexts.then((r) => ({
          round, channel: 'CONTACT_SMS' as const, targets: contacts.size, sent: r.sent, at,
        })),
      );
    }
    // Save each channel as it finishes: a slow mail server must not hide a push that already went out.
    // Appends run one at a time because each one rewrites the whole JSON column.
    let saves: Promise<unknown> = Promise.resolve();
    const stored = readOutcomes(alert.channelOutcomes);
    await Promise.all(
      work.map((w) =>
        w.then((outcome) => {
          stored.push(outcome);
          const snapshot = stored.slice(-MAX_STORED_OUTCOMES);
          saves = saves.then(() =>
            prisma.sosAlert.update({ where: { id: alert.id }, data: { channelOutcomes: snapshot as unknown as Prisma.InputJsonValue } }),
          );
          return saves;
        }),
      ),
    );
    if (!stored.some((o) => o.round === round && o.channel !== 'CONTACT_SMS' && o.sent > 0)) {
      log.error({ sosAlertId: alert.id, round }, 'SOS round reached no platform staff');
    }
    return true;
  } catch (e) {
    log.error({ err: (e as Error).message, sosAlertId: alertId }, 'SOS alert round failed');
    return false;
  }
}

/** Repeat every open alert nobody has acknowledged. Runs from the safety-alerts job. */
export async function runSosEscalation(now: Date = new Date()): Promise<{ open: number; repeated: number }> {
  const due = await prisma.sosAlert.findMany({
    where: {
      status: 'ACTIVE',
      acknowledgedAt: null,
      OR: [{ lastAlertedAt: null }, { lastAlertedAt: { lt: new Date(now.getTime() - SOS_REPEAT_MS) } }],
    },
    select: { id: true },
    take: 50,
  });
  let repeated = 0;
  for (const a of due) if (await runSosRound(a.id, now)) repeated++;
  return { open: due.length, repeated };
}
