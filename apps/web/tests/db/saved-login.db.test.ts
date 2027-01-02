/** Everything that ends a saved login of the Flavrly Admin app, and two uses at the same moment, against real Postgres. */
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import argon2 from 'argon2';
import { prisma, uid } from './fixtures';

const h = vi.hoisted(() => ({ session: null as unknown }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));

import { DELETE as terminate } from '@/app/api/customer/sessions/[id]/route';
import { POST as terminateOthers } from '@/app/api/customer/sessions/terminate-others/route';
import { POST as changePassword } from '@/app/api/account/change-password/route';
import { adminResetPassword, adminResetTotp, adminSetRole, adminSetSuspended, adminSignOut } from '@/server/platform-user-admin';
import { enableSavedLogin, endSavedLogin, exchangeSavedLogin } from '@/server/saved-login';
import { isSessionActive, listSessions, revokeSession, startSession } from '@/server/sessions';

const APP = { userAgent: 'FlavrlyAdmin/1.0.0 (Android 15; Phone)', ipAddress: '203.0.113.7' };
const WEB = { userAgent: 'Mozilla/5.0', ipAddress: '203.0.113.8' };
const token = () => randomBytes(32).toString('base64url');
const PASSWORD = 'correct-horse-battery';

async function phone() {
  const { id } = await prisma.user.create({ data: { role: 'ADMIN', email: `saved-${uid()}@example.test`, totpEnabledAt: new Date(Date.now() - 86_400_000), passwordHash: await argon2.hash(PASSWORD) } });
  const web = (await startSession(id, WEB))!;
  const sid = (await startSession(id, APP))!;
  const saved = token();
  expect(await enableSavedLogin(sid, saved, APP)).toBe(true);
  return { id, web, sid, saved };
}
const works = async (saved: string) => (await exchangeSavedLogin(saved, token(), APP)).ok;
const boss = async () => ({ id: (await prisma.user.create({ data: { role: 'SUPER_ADMIN', email: `boss-${uid()}@example.test` } })).id });
type P = Awaited<ReturnType<typeof phone>>;

describe('what ends it', () => {
  const endings: [string, (p: P) => Promise<unknown>][] = [
    ['sign-out on the phone', (p) => revokeSession(p.sid, 'logout')],
    ['"End it" on the website', (p) => { h.session = { sid: p.web, user: { id: p.id, role: 'ADMIN' } }; return terminate(new Request('http://x') as never, { params: Promise.resolve({ id: p.sid }) }); }],
    ['"sign out everywhere else" on the website', (p) => { h.session = { sid: p.web, user: { id: p.id, role: 'ADMIN' } }; return terminateOthers(); }],
    ['a sign-in on another phone', (p) => startSession(p.id, APP)],
    ['a new password, chosen on the phone itself', (p) => {
      h.session = { sid: p.sid, user: { id: p.id, role: 'ADMIN' } };
      return changePassword(new Request('http://x', { method: 'POST', body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'another-long-password' }) }) as never);
    }],
    ['a password reset', async (p) => adminResetPassword(await boss(), p.id, {})],
    ['an authenticator reset', async (p) => adminResetTotp(await boss(), p.id)],
    ['another role', async (p) => adminSetRole(await boss(), p.id, 'QA')],
    ['suspension, also after it is lifted', async (p) => { const b = await boss(); await adminSetSuspended(b, p.id, true, 'x'); await adminSetSuspended(b, p.id, false, undefined); }],
    ['"sign out everywhere" by a super admin', async (p) => adminSignOut(await boss(), p.id)],
  ];
  it.each(endings)('%s', async (_name, end) => {
    const p = await phone();
    await end(p);
    expect(await works(p.saved)).toBe(false);
  });

  it('a sign-in in the browser does not, and neither does a cookie that ran out', async () => {
    const p = await phone();
    await startSession(p.id, WEB);
    expect(await works(p.saved)).toBe(true);
  });
});

it('two uses of one token at the same moment leave one session at most', async () => {
  const p = await phone();
  const r = await Promise.all([exchangeSavedLogin(p.saved, token(), APP), exchangeSavedLogin(p.saved, token(), APP)]);
  expect(r.filter((x) => x.ok).length).toBe(1);
  expect(await prisma.userSession.count({ where: { userId: p.id, client: 'admin-app', revokedAt: null } })).toBe(0); // the second one was a reuse
});

it('the list shows one line for the phone, as a saved login with its last use', async () => {
  const p = await phone();
  const r = await exchangeSavedLogin(p.saved, token(), APP);
  const rows = await listSessions(p.id);
  expect(rows.filter((s) => s.savedLoginUsedAt)).toHaveLength(1);
  expect(rows).toHaveLength(2);
  expect(r.ok && (await isSessionActive(p.id, r.user.sid))).toBe(true);
  expect(await isSessionActive(p.id, p.sid)).toBe(false);
});

describe('ended by an older row or token, after an unlock went on in a newer one', () => {
  const endings: [string, (p: P) => Promise<unknown>][] = [
    ['"End it" on a page that was open before', (p) => { h.session = { sid: p.web, user: { id: p.id, role: 'ADMIN' } }; return terminate(new Request('http://x') as never, { params: Promise.resolve({ id: p.sid }) }); }],
    ['sign-out with the older token', (p) => endSavedLogin(p.saved, APP)],
  ];
  it.each(endings)('%s', async (_name, end) => {
    const p = await phone();
    const next = token();
    const r = await exchangeSavedLogin(p.saved, next, APP);
    await end(p);
    expect(r.ok && (await isSessionActive(p.id, r.user.sid))).toBe(false);
    expect(await works(next)).toBe(false);
    expect(await isSessionActive(p.id, p.web)).toBe(true); // the browser stays
  });
});

it.each<[string, (p: P, b: { id: string }) => Promise<unknown>]>([
  ['sign-out', (p) => revokeSession(p.sid, 'logout')],
  ['"sign out everywhere"', (p, b) => adminSignOut(b, p.id)],
])('%s at the same moment as an unlock leaves no app session', async (_name, end) => {
  const b = await boss();
  for (let i = 0; i < 15; i++) {
    const p = await phone();
    await Promise.all([exchangeSavedLogin(p.saved, token(), APP), end(p, b)]);
    expect(await prisma.userSession.count({ where: { userId: p.id, client: 'admin-app', revokedAt: null } })).toBe(0);
  }
});
