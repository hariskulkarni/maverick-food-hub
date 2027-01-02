/** The slot of the Flavrly Admin app next to the browser's, against real Postgres. */
import { describe, expect, it, vi } from 'vitest';
import type { Role } from '@prisma/client';
import { prisma, uid } from './fixtures';

const h = vi.hoisted(() => ({ session: null as unknown }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));

import { POST as terminateOthers } from '@/app/api/customer/sessions/terminate-others/route';
import { adminSignOut } from '@/server/platform-user-admin';
import { isSessionActive, listSessions, revokeSession, startSession } from '@/server/sessions';

const APP = { userAgent: 'FlavrlyAdmin/1.0.0 (Android 15; Phone)' };
const WEB = { userAgent: 'Mozilla/5.0' };
const account = async (role: Role = 'ADMIN') => (await prisma.user.create({ data: { role, email: `app-${uid()}@example.test` } })).id;
const live = (id: string, ...sids: (string | null)[]) => Promise.all(sids.map((s) => isSessionActive(id, s)));

describe('session slots', () => {
  it('app and browser live side by side; a second phone ends the first, a second browser the first browser', async () => {
    const id = await account();
    const web = await startSession(id, WEB);
    const phone = await startSession(id, APP);
    expect(await live(id, web, phone)).toEqual([true, true]);
    const phone2 = await startSession(id, APP);
    expect(await live(id, web, phone, phone2)).toEqual([true, false, true]);
    const web2 = await startSession(id, WEB);
    expect(await live(id, web, phone2, web2)).toEqual([false, true, true]);
    expect((await listSessions(id)).filter((s) => s.active)).toHaveLength(2);
  });

  it('two phones at the same moment leave one', async () => {
    const id = await account('SUPER_ADMIN');
    const sids = await Promise.all([startSession(id, APP), startSession(id, APP), startSession(id, APP)]);
    expect((await live(id, ...sids)).filter(Boolean)).toHaveLength(1);
  });

  it('other accounts get no extra slot by calling themselves the app', async () => {
    const id = await account('CUSTOMER');
    const web = await startSession(id, WEB);
    const fake = await startSession(id, APP);
    expect(await live(id, web, fake)).toEqual([false, true]);
  });

  it('sign-out ends only its own session; "sign out everywhere" and a role change end both', async () => {
    const id = await account();
    const web = await startSession(id, WEB);
    const phone = await startSession(id, APP);
    await revokeSession(phone!, 'logout');
    expect(await live(id, web, phone)).toEqual([true, false]);
    const phone2 = await startSession(id, APP);
    await adminSignOut({ id: await account('SUPER_ADMIN') }, id);
    expect(await live(id, web, phone2)).toEqual([false, false]);
    const phone3 = await startSession(id, APP);
    await prisma.user.update({ where: { id }, data: { role: 'CUSTOMER' } });
    expect(await live(id, phone3)).toEqual([false]);
  });

  it('"sign out everywhere else" keeps the one that asks, from either side', async () => {
    const id = await account();
    for (const fromApp of [true, false]) {
      const web = await startSession(id, WEB);
      const phone = await startSession(id, APP);
      h.session = { sid: fromApp ? phone : web, user: { id, role: 'ADMIN' } };
      expect((await terminateOthers()).status).toBe(200);
      expect(await live(id, web, phone)).toEqual([!fromApp, fromApp]);
    }
  });

  it('a session of somebody else never counts', async () => {
    const [a, b] = [await account(), await account()];
    expect(await live(b, await startSession(a, APP))).toEqual([false]);
  });
});
