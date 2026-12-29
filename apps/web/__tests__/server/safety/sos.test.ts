/** SOS rounds record what each channel really did, and repeat until acknowledged. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ alert: null as any, pushSent: 0, smsOk: false, contactsSent: 0, pushes: 0, recent: 1, logs: [] as any[] }));
vi.mock('@/server/db', () => ({
  prisma: {
    sosAlert: {
      findUnique: async () => ({ ...m.alert }),
      count: async () => m.recent,
      findMany: async () => (m.alert.status === 'ACTIVE' && !m.alert.acknowledgedAt ? [{ id: m.alert.id }] : []),
      updateMany: async ({ where, data }: any) => {
        if (m.alert.alertRounds !== where.alertRounds || m.alert.acknowledgedAt) return { count: 0 };
        Object.assign(m.alert, data);
        return { count: 1 };
      },
      update: async ({ data }: any) => Object.assign(m.alert, data),
    },
    user: { findMany: async () => [{ id: 'admin1', email: null, phone: 'fake-phone' }] },
    notificationLog: { create: async ({ data }: any) => { m.logs.push(data); } },
  },
}));
vi.mock('@/server/push/webpush', () => ({ sendWebPush: async () => { m.pushes++; return { sent: m.pushSent }; } }));
vi.mock('@/server/notifications', () => ({ notify: { sms: async () => ({ ok: m.smsOk }), email: async () => ({ ok: false }) } }));
vi.mock('@/server/notify-templates', () => ({ sendSosToEmergencyContacts: async () => ({ sent: m.contactsSent }) }));
vi.mock('@/server/log', () => ({ log: { error: () => {}, warn: () => {}, info: () => {} } }));

import { runSosEscalation, runSosRound, sosDelivery } from '@/server/safety/sos';

beforeEach(() => {
  m.pushSent = 0; m.smsOk = false; m.contactsSent = 0; m.pushes = 0; m.recent = 1; m.logs = [];
  m.alert = {
    id: 's1', status: 'ACTIVE', acknowledgedAt: null, alertRounds: 0, channelOutcomes: null, lastAlertedAt: null,
    triggeredAt: new Date(), lat: null, lng: null,
    rider: { user: { name: 'Test Rider' }, emergencyContacts: [{ phone: 'fake-1' }], preferences: null },
  };
});

describe('SOS alert rounds', () => {
  it('reports nobody reached when every channel fails, and journals the push as FAILED', async () => {
    await runSosRound('s1');
    expect(sosDelivery(m.alert)).toMatchObject({ attempted: true, staffReached: 0, contactsReached: 0, contactsConfigured: 1, emergencyNumber: '112' });
    expect(m.logs).toEqual([expect.objectContaining({ status: 'FAILED', sentAt: null })]);
  });
  it('reports only the people a provider accepted a message for', async () => {
    m.pushSent = 2; m.contactsSent = 1;
    await runSosRound('s1');
    expect(sosDelivery(m.alert)).toMatchObject({ staffReached: 1, contactsReached: 1 });
  });
  it('stops texting contacts after three alerts in an hour, but still alerts staff', async () => {
    m.pushSent = 1; m.contactsSent = 1; m.recent = 4;
    await runSosRound('s1');
    expect(sosDelivery(m.alert)).toMatchObject({ staffReached: 1, contactsReached: 0, contactsConfigured: 1 });
  });
  it('repeats the staff push, not the contact texts, until acknowledged', async () => {
    await runSosRound('s1');
    await runSosEscalation();
    expect(m.alert.alertRounds).toBe(2);
    expect(m.pushes).toBe(2);
    expect(m.alert.channelOutcomes.filter((o: any) => o.channel === 'CONTACT_SMS')).toHaveLength(1);
    m.alert.acknowledgedAt = new Date();
    expect(await runSosEscalation()).toEqual({ open: 0, repeated: 0 });
    expect(await runSosRound('s1')).toBe(false);
    expect(m.pushes).toBe(2);
  });
});
