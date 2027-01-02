/**
 * Auth: NextAuth v5 with two flows.
 *  - phone-otp: customers and riders. OTP printed to dev console (mock), sent via SMS in prod.
 *  - email-password: admin and kitchen users. Argon2id-hashed passwords.
 *
 * Role enforcement happens here (in `authorize`) and again in middleware + route helpers.
 */

import NextAuth, { CredentialsSignin, type NextAuthConfig, type Session } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import { prisma } from './db';
import { Role } from '@prisma/client';
import { sendOtp, verifyOtp } from './otp';
import { authEdgeConfig } from './auth.config';
import {
  getPlatformSecurity,
  ipMatchesAllowlist,
  isLockedOut,
  recordLoginFailure,
  recordLoginSuccess
} from './2fa';
import { audit } from './audit';
import { headers } from 'next/headers';
import { requestMeta } from './http/client-ip';
import { startSession, isSessionActive, revokeSession } from './sessions';
import { isStaffTotpRole, consumeUserTotp, isBreakGlassEmail, claimTotpTry, isRecoveryCodeFormat, consumeRecoveryCode } from './user-totp';
import { verifyWidgetAccessToken } from './msg91-widget';
import { phoneOtpRoleAllowed } from './phone-otp-policy';
import { customerEmailUnproven, linkGoogleToPhoneAccount } from './customer-phone';
import { toIndianMobileE164 } from './phone';
import { claimPhoneOrderAccount, findUserByEmail, findUserByPhone, normalizeEmail } from './user-lookup';
import { unprovenSignupPath } from './auth/email-confirmation';
import { alertSuperAdminSignIn } from './auth/signin-alert';
import { passwordMatches } from './auth/password';
import { rateLimit } from './http/rate-limit';
import { SAVED_LOGIN, exchangeSavedLogin } from './saved-login';
import { log } from './log';

declare module 'next-auth' {
  interface Session {
    /** UserSession.id of this very session: an account may have one in the browser and one in the admin app. */
    sid?: string;
    user: {
      id: string;
      role: Role;
      name?: string | null;
      email?: string | null;
      phone?: string | null;
      /** CUSTOMER has an OTP-verified phone (User.phoneVerifiedAt). */
      phoneVerified?: boolean;
      branchId?: string | null;
    };
  }
}

/**
 * Whether an unknown phone/email may self-register a CUSTOMER account on first
 * login. Default ON (a storefront needs open signup). Set
 * ALLOW_CUSTOMER_SELF_SIGNUP=false to lock the platform down so ONLY
 * pre-registered/invited accounts can log in anywhere. Staff (email-password)
 * and riders (rider auth) already require pre-existing accounts regardless.
 */
export function allowCustomerSelfSignup(): boolean {
  return process.env.ALLOW_CUSTOMER_SELF_SIGNUP !== 'false';
}

/** Client IP + user agent of the current request, for callbacks that get no request argument. */
async function currentRequestMeta() {
  try {
    return requestMeta(await headers());
  } catch {
    return requestMeta(null); // no request context
  }
}

export const authConfig: NextAuthConfig = {
  ...authEdgeConfig,
  providers: [
    Credentials({
      id: 'phone-otp',
      name: 'Phone OTP',
      credentials: {
        phone: { label: 'Phone', type: 'tel' },
        code: { label: 'Code', type: 'text' }
      },
      async authorize(creds) {
        const meta = await currentRequestMeta();
        const phone = toIndianMobileE164(String(creds?.phone ?? ''));
        const code = String(creds?.code ?? '').trim();
        if (!phone || !code) return null;
        const ok = await verifyOtp({ phone, code, purpose: 'login' }); // never the caller's choice: other codes must not sign in
        if (!ok) return null;
        // We need to know whether this is a *new* customer to decide whether
        // to issue a signup bonus, so check before upserting.
        const existing = await findUserByPhone(phone);
        // Suspended accounts cannot log in (a super-admin has blocked them).
        if (existing?.suspendedAt || existing?.deletedAt) {
          await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: existing.deletedAt ? 'deleted' : 'suspended', provider: 'phone-otp' } }).catch(() => {});
          return null;
        }
        // C11: refuse staff — phone-OTP must not grant an ADMIN/SUPER_ADMIN/KITCHEN
        // session, bypassing password, TOTP and the IP allowlist.
        if (existing && !phoneOtpRoleAllowed(existing.role)) {
          await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: 'phone_otp_staff_blocked', role: existing.role, provider: 'phone-otp' } }).catch(() => {});
          return null;
        }
        if ((!existing || existing.createdByPhoneOrder) && !allowCustomerSelfSignup()) {
          // Locked-down mode: an unregistered phone cannot create an account by
          // logging in. (Even though the OTP was valid.) They must be onboarded
          // first. Audit so admins can see attempts.
          await audit('auth.login.unregistered', { ...meta, entityType: 'User', after: { phone, provider: 'phone-otp' } }).catch(() => {});
          return null;
        }
        // The OTP just proved this phone, so record it as verified.
        const user = existing ?? await prisma.user.create({ data: { phone, role: Role.CUSTOMER, phoneVerifiedAt: new Date() } });
        if (existing && !existing.phoneVerifiedAt) {
          await prisma.user.update({ where: { id: existing.id }, data: { phoneVerifiedAt: new Date() } });
        }
        if (!existing || (existing.createdByPhoneOrder && (await claimPhoneOrderAccount(existing.id)))) {
          // First-time OTP verification = signup. Phone is known here (and is
          // the canonical anti-abuse key), so phone-based dedup works. IP isn't
          // surfaced through next-auth's authorize() — admins can opt-out of
          // IP checks via the SignupBonusConfig if they want a stricter mode.
          try {
            const { grantSignupBonus } = await import('./signup-bonus');
            await grantSignupBonus(user.id, { phone });
          } catch (e) {
            log.error({ userId: user.id, err: (e as Error).message }, 'signup bonus not granted');
          }
        }
        return { id: user.id, name: user.name ?? null, email: user.email ?? null };
      }
    }),
    // MSG91 OTP Widget — multi-channel (SMS/WhatsApp/Voice/Email) customer OTP.
    // The browser widget verifies the code and returns a signed access-token;
    // we confirm it with MSG91 and derive the phone from the token itself.
    // Enabled only when the widget env is configured (else the built-in phone
    // OTP flow above is used). Same customer provisioning + signup bonus.
    Credentials({
      id: 'msg91-widget',
      name: 'MSG91 Widget OTP',
      credentials: {
        accessToken: { label: 'Access Token', type: 'text' },
        phone: { label: 'Phone', type: 'tel' }
      },
      async authorize(creds) {
        const token = String(creds?.accessToken ?? '').trim();
        const claimed = String(creds?.phone ?? '').trim();
        if (!token) return null;
        const { ok, phone } = await verifyWidgetAccessToken(token, claimed);
        if (!ok || !phone) return null;
        const meta = await currentRequestMeta();
        const existing = await findUserByPhone(phone);
        if (existing?.suspendedAt || existing?.deletedAt) {
          await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: existing.deletedAt ? 'deleted' : 'suspended', provider: 'msg91-widget' } }).catch(() => {});
          return null;
        }
        // C11: same staff block as the built-in phone-OTP provider.
        if (existing && !phoneOtpRoleAllowed(existing.role)) {
          await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: 'phone_otp_staff_blocked', role: existing.role, provider: 'msg91-widget' } }).catch(() => {});
          return null;
        }
        if ((!existing || existing.createdByPhoneOrder) && !allowCustomerSelfSignup()) {
          await audit('auth.login.unregistered', { ...meta, entityType: 'User', after: { phone, provider: 'msg91-widget' } }).catch(() => {});
          return null;
        }
        const user = existing ?? await prisma.user.create({ data: { phone, role: Role.CUSTOMER, phoneVerifiedAt: new Date() } });
        if (existing && !existing.phoneVerifiedAt) {
          await prisma.user.update({ where: { id: existing.id }, data: { phoneVerifiedAt: new Date() } });
        }
        if (!existing || (existing.createdByPhoneOrder && (await claimPhoneOrderAccount(existing.id)))) {
          try {
            const { grantSignupBonus } = await import('./signup-bonus');
            await grantSignupBonus(user.id, { phone });
          } catch (e) {
            log.error({ userId: user.id, err: (e as Error).message }, 'signup bonus not granted');
          }
        }
        return { id: user.id, name: user.name ?? null, email: user.email ?? null };
      }
    }),
    // Google account → existing phone account link. Minted only by
    // POST /api/customer/phone/verify after the signed-in Google customer proved
    // the phone by OTP and the phone's account has no email; the customer then
    // confirms "link". Signs in as the existing account (server/customer-phone.ts).
    Credentials({
      id: 'phone-link',
      name: 'Link Google to phone account',
      credentials: { ticket: { label: 'Ticket', type: 'text' } },
      async authorize(creds) {
        const ticket = String(creds?.ticket ?? '').trim();
        if (!ticket) return null;
        return linkGoogleToPhoneAccount(ticket);
      }
    }),
    Credentials({
      id: 'email-password',
      name: 'Email + Password',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        totp: { label: 'TOTP', type: 'text' }
      },
      async authorize(creds, req) {
        const meta = requestMeta(req?.headers as Headers | undefined);
        const email = normalizeEmail(String(creds?.email ?? ''));
        const password = String(creds?.password ?? '');
        const totp = String(creds?.totp ?? '').trim();
        if (!email || !password) return null;

        // Look up policy + lockout state up front. We read it before validating
        // the password so a brute-forcer can't bypass lockout by spamming.
        // null = saved settings exist but cannot be read (super admins are refused below).
        const sec = await getPlatformSecurity().catch(() => null);
        const lockoutMinutes = sec?.lockoutMinutes ?? 15;
        if (await isLockedOut(email, meta.ipAddress)) {
          await audit('auth.login.locked', { ...meta, entityType: 'User', after: { email } }).catch(() => {});
          return null;
        }

        const user = await findUserByEmail(email);
        const ok = await passwordMatches(user?.passwordHash, password);
        if (!user || !user.passwordHash) {
          await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
          await audit('auth.login.failed', { ...meta, entityType: 'User', after: { reason: 'unknown_account', email } }).catch(() => {});
          return null;
        }
        // Password login is for STAFF + PLATFORM-team roles only. Customers and
        // riders authenticate via OTP (and the rider native app), never here.
        if (user.role === Role.CUSTOMER || user.role === Role.RIDER) return null;
        // Suspended accounts cannot log in (a super-admin has blocked them).
        if (user.suspendedAt || user.deletedAt) {
          await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
          await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: user.deletedAt ? 'deleted' : 'suspended' } }).catch(() => {});
          return null;
        }

        if (!ok) {
          await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
          await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'bad_password' } }).catch(() => {});
          return null;
        }

        // A SUPER_ADMIN-issued password must be changed first (login UI does
        // this via /api/auth/staff/change-password); no session until then.
        if (user.mustChangePassword) {
          await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'must_change_password' } }).catch(() => {});
          return null;
        }

        // Super-admin keeps the IP allowlist gate.
        // Break-glass accounts (env BREAKGLASS_EMAILS) skip the IP allowlist and
        // 2FA gates so they can always sign in with email + password in an
        // emergency. Single-factor top-level access — every such login is audited.
        const isBreak = isBreakGlassEmail(user.email);

        // Unreadable settings may hold an allowlist, so refuse rather than skip it.
        if (!isBreak && user.role === Role.SUPER_ADMIN && !sec) {
          log.error('[auth] platform security settings cannot be read; super-admin sign-in refused. Restore INTEGRATION_ENCRYPTION_KEY.');
          await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'security_settings_unreadable' } }).catch(() => {});
          return null;
        }
        if (!isBreak && user.role === Role.SUPER_ADMIN && sec?.allowlist && sec.allowlist.length > 0) {
          // C10: the allowlist must key on a header the client cannot forge.
          const ip = meta.ipAddress ?? '';
          if (!ip || !ipMatchesAllowlist(ip, sec.allowlist)) {
            await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
            await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'ip_not_allowlisted', ip } }).catch(() => {});
            return null;
          }
        }

        // Per-user Google Authenticator (2FA) for every staff + platform-team
        // role (STAFF_TOTP_ROLES). Must be enrolled AND present a valid
        // 6-digit code on every login. Enrollment: /api/auth/staff/precheck+enroll.
        // Break-glass accounts are exempt.
        if (!isBreak && isStaffTotpRole(user.role)) {
          if (!user.totpEnabledAt) {
            await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
            await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'totp_not_enrolled' } }).catch(() => {});
            return null;
          }
          // Guesses spread over many networks share this limit; an empty code is not a guess.
          if (totp && !(await claimTotpTry(email, lockoutMinutes))) {
            await audit('auth.login.locked', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { email, via: 'totp' } }).catch(() => {});
            return null;
          }
          // F15: consume the code (single-use) — a replayed code is refused.
          // A recovery code (lost authenticator) is accepted once in its place.
          const usedRecovery = !!totp && isRecoveryCodeFormat(totp) && (await consumeRecoveryCode(user.id, totp));
          if (usedRecovery) {
            await audit('auth.totp.recovery_code_used', { ...meta, actorId: user.id, actorRole: user.role, entityType: 'User', entityId: user.id }).catch(() => {});
          }
          if (!usedRecovery && (!totp || !(await consumeUserTotp(user, totp)))) {
            await recordLoginFailure(email, lockoutMinutes, meta.ipAddress);
            await audit('auth.login.failed', { ...meta, actorId: user.id, entityType: 'User', entityId: user.id, after: { reason: 'totp_invalid' } }).catch(() => {});
            return null;
          }
        }

        if (isBreak) {
          await audit('auth.login.breakglass', { ...meta, actorId: user.id, actorRole: user.role, entityType: 'User', entityId: user.id, after: { email: user.email } }).catch(() => {});
        }

        await recordLoginSuccess(email);
        await audit('auth.login.success', { ...meta, actorId: user.id, actorRole: user.role, entityType: 'User', entityId: user.id, after: { provider: 'email-password', breakGlass: isBreak } }).catch(() => {});
        await alertSuperAdminSignIn(user, meta, isBreak);
        return { id: user.id, name: user.name ?? null, email: user.email ?? null };
      }
    }),
    // The Flavrly Admin app, after the person unlocked it, and the Flavrly Kitchen app: a saved login for a new session (server/saved-login.ts).
    Credentials({
      id: SAVED_LOGIN,
      name: 'Saved login of a staff app',
      credentials: { token: { type: 'text' }, next: { type: 'text' } },
      async authorize(creds, req) {
        // The app reads `code`: only 'ended' makes it forget the saved login.
        const refuse = (code: string) => Object.assign(new CredentialsSignin(), { code });
        if (!(await rateLimit(req, { name: SAVED_LOGIN, limit: 30, windowMs: 600_000 })).ok) throw refuse('later');
        const r = await exchangeSavedLogin(String(creds?.token ?? ''), String(creds?.next ?? ''), requestMeta(req.headers));
        if (!r.ok) throw refuse(r.code);
        return r.user;
      }
    }),
    // Google OAuth — customer sign-in on tenant login pages. Conditional on env so
    // local/dev builds without Google credentials still boot.
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [Google({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET })]
      : [])
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      // Google flow: provision/lookup a User by email. New emails become CUSTOMER.
      // F1: Google is a CUSTOMER login factor only. An existing staff, platform
      // or rider account is refused — Google alone must never bypass the
      // password + TOTP + IP-allowlist gates of the email-password provider.
      if (account?.provider === 'google') {
        const meta = await currentRequestMeta();
        const email = normalizeEmail(user.email);
        if (!email || profile?.email_verified === false) return false;
        const existing = await findUserByEmail(email);
        if (existing) {
          if (existing.deletedAt || existing.suspendedAt) {
            await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: existing.deletedAt ? 'deleted' : 'suspended', provider: 'google' } }).catch(() => {});
            return false;
          }
          // A stranger's waiting restaurant signup must not block the address's real owner:
          // they say on this page whether it is theirs, and "no" frees the address.
          const signupPath = existing.role === Role.ADMIN ? await unprovenSignupPath(existing.id) : null;
          if (signupPath) return signupPath;
          const unproven = await customerEmailUnproven(existing.id);
          // A rider who typed someone else's address must not block that person's Google
          // sign-in: the address is released below. Every other non-customer is refused.
          const releaseFromRider = existing.role === Role.RIDER && unproven && !!existing.phone;
          if (existing.role !== Role.CUSTOMER && !releaseFromRider) {
            await audit('auth.login.failed', { ...meta, actorId: existing.id, entityType: 'User', entityId: existing.id, after: { reason: 'google_role_blocked', role: existing.role, provider: 'google' } }).catch(() => {});
            return false;
          }
          if (!unproven || !existing.phone) {
            if (unproven) {
              // No phone, so Google is the only way in. Keep the account, but end every
              // session opened before this address was proven.
              const { revokeAllSessions } = await import('./platform-user-admin');
              await revokeAllSessions(prisma, existing.id, 'email_verified');
              await audit('customer.email.verified', { ...meta, actorId: existing.id, actorRole: existing.role, entityType: 'User', entityId: existing.id }).catch(() => {});
            }
            (user as any).id = existing.id;
            return true;
          }
          // The phone account may belong to someone else who typed this address, so free
          // the address and start a new account. The phone step that follows offers to
          // link the two again once the caller proves the number.
          if (allowCustomerSelfSignup()) {
            await prisma.user.update({ where: { id: existing.id }, data: { email: null } });
            await audit('customer.email.released', { ...meta, entityType: 'User', entityId: existing.id, after: { reason: 'unproven' } }).catch(() => {});
          }
        }
        if (!allowCustomerSelfSignup()) {
          // Locked-down mode: unknown Google account cannot self-register.
          // Refused (no account is created); land on a friendly explanation
          // instead of the generic auth error page.
          await audit('auth.login.unregistered', { ...meta, entityType: 'User', after: { email, provider: 'google' } }).catch(() => {});
          return '/login/invite-only';
        }
        const created = await prisma.user.create({
          data: { email, name: user.name ?? null, role: Role.CUSTOMER }
        });
        (user as any).id = created.id;
        // Best-effort signup-bonus grant. Failures must not block signin.
        // Phone is unknown at Google-OAuth signup so we can't enforce the
        // phone abuse-check here; IP also isn't surfaced through next-auth's
        // signIn callback. Phone-based grants happen on first OTP verification.
        try {
          const { grantSignupBonus } = await import('./signup-bonus');
          await grantSignupBonus(created.id, { phone: null, ipAddress: null });
        } catch (e) {
          log.error({ userId: created.id, err: (e as Error).message }, 'signup bonus not granted');
        }
        return true;
      }
      return true;
    },
    async jwt({ token, user, account }) {
      // Fresh login: `user` is only present on the first call right after
      // authorize(). Mint a new session (revoking the user's other devices) and
      // stamp its id into the token. Capture device/IP best-effort for history.
      if (user?.id) {
        token.uid = user.id;
        // A saved login has made its session already, in the same step that used up the old token.
        const sid = account?.provider === SAVED_LOGIN
          ? (user as { sid?: string }).sid
          : await startSession(user.id, await currentRequestMeta());
        // Without a session row this login could never be revoked, so refuse it.
        if (!sid) throw new Error('Could not start a session. Please try again.');
        token.sid = sid;
      }
      if (token.uid) {
        // Single-active-session gate: if this token's sid is no longer the
        // user's current session (a newer login superseded it, or it was
        // terminated), invalidate the token so session() returns null below.
        const uid = token.uid as string;
        const checked = await (async () => {
          if (!(await isSessionActive(uid, token.sid as string | undefined))) return { active: false as const };
          return { active: true as const, u: await prisma.user.findUnique({ where: { id: uid }, include: { branchMemberships: { take: 1 } } }) };
        })().catch((e) => {
          log.error({ err: (e as Error).message }, '[auth] session check failed');
          return null;
        });
        // The database could not answer: no session for this request, but keep the
        // cookie, so the next request is checked again and nobody is signed out.
        if (!checked) return { ...token, unverified: true };
        delete token.unverified;
        if (!checked.active) {
          // Strip identity entirely so neither node guards nor edge middleware
          // see a usable role — the next request lands on /login.
          return { invalid: true } as typeof token;
        }
        const u = checked.u;
        if (u && (u.suspendedAt || u.deletedAt)) {
          return { invalid: true } as typeof token;
        }
        if (u) {
          token.role = u.role;
          token.phone = u.phone;
          token.phoneVerified = !!u.phoneVerifiedAt;
          token.email = u.email;
          token.name = u.name;
          token.branchId = u.branchMemberships[0]?.branchId ?? null;
        }
      }
      return token;
    },
    async session({ session, token }) {
      // Token was invalidated by single-session enforcement (logged out from
      // another device, or session terminated) → no session at all.
      if ((token as any).invalid || token.unverified || !token.uid) {
        return null as unknown as Session;
      }
      const s = session as Session;
      s.sid = token.sid as string | undefined;
      s.user.id = (token.uid as string) ?? '';
      s.user.role = (token.role as Role) ?? Role.CUSTOMER;
      s.user.phone = (token.phone as string | null) ?? null;
      s.user.phoneVerified = token.phoneVerified === true;
      s.user.email = (token.email as string | null) ?? null;
      s.user.name = (token.name as string | null) ?? null;
      s.user.branchId = (token.branchId as string | null) ?? null;
      return s;
    }
  },
  events: {
    // Revoke the DB session on explicit sign-out so login history reflects it
    // and the sid can never be reused. Best-effort — never blocks logout.
    async signOut(message) {
      const sid = (message as { token?: { sid?: string } })?.token?.sid;
      if (sid) await revokeSession(sid, 'logout');
    }
  }
};

const nextAuth = NextAuth(authConfig);
export const { handlers, signIn, signOut } = nextAuth;

/**
 * The signed-in session, or null. When the session callback returns null, NextAuth hands back the token as `user`,
 * without an id. Nobody may see that as signed in.
 */
export async function auth(): Promise<Session | null> {
  const session = await nextAuth.auth();
  return session?.user?.id ? session : null;
}

export async function requireRole(roles: Role[]): Promise<Session> {
  const session = await auth();
  if (!session?.user || !roles.includes(session.user.role)) {
    throw new Response('Forbidden', { status: 403 });
  }
  return session;
}

export { sendOtp };
