/**
 * Per-user Google Authenticator (TOTP) 2FA for staff + platform-team roles
 * (ADMIN / SUPER_ADMIN / KITCHEN / ADMIN_ASSIST / DEVELOPER / QA / GUEST). Customers and riders never use this — they
 * authenticate via phone OTP.
 *
 * Model (fields on User):
 *   totpSecret        — active, verified secret (AES-256-GCM encrypted)
 *   totpPendingSecret — secret awaiting first confirmation (encrypted)
 *   totpEnabledAt     — set once enrollment is confirmed; null ⇒ not enrolled
 *
 * Flow: startEnrollment() mints a pending secret + QR → the user scans it in
 * Google Authenticator → confirmEnrollment() verifies the first code and
 * promotes pending → active. Login then requires a valid code every time.
 * A super-admin can resetUserTotp() to force re-enrollment.
 */
import crypto from 'node:crypto';
import { randomStringFromAlphabet } from '@/server/secure-random';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { prisma } from './db';
import { log } from './log';
import { encryptJSON, decryptJSON } from './crypto';
import { Role } from '@prisma/client';

const ISSUER = 'Flavrly';

// Tolerate +/-1 30s step of clock drift between the authenticator device and
// this server. Never widen beyond 1 — each extra step enlarges the brute-force
// surface. (otplib's `authenticator` is a shared singleton, so this also governs
// server/2fa.ts; it is set explicitly there too.)
authenticator.options = { ...authenticator.options, window: 1 };

/**
 * Roles that must use a Google Authenticator code as a second factor: every
 * role that signs in with email + password (restaurant staff and the platform
 * team). Customers and riders use phone OTP instead.
 */
export const STAFF_TOTP_ROLES: Role[] = [
  Role.ADMIN, Role.SUPER_ADMIN, Role.KITCHEN,
  Role.ADMIN_ASSIST, Role.DEVELOPER, Role.QA, Role.GUEST,
];
export function isStaffTotpRole(role: Role | string | null | undefined): boolean {
  return !!role && (STAFF_TOTP_ROLES as string[]).includes(String(role));
}

/**
 * Break-glass accounts (env `BREAKGLASS_EMAILS`, comma-separated) are exempt
 * from the Google Authenticator + IP-allowlist gates so they can always sign in
 * with email + password in an emergency. Use sparingly — this is single-factor
 * top-level access. Every break-glass login is audited.
 */
export function isBreakGlassEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = (process.env.BREAKGLASS_EMAILS || '')
    .toLowerCase()
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return list.includes(email.toLowerCase().trim());
}

const enc = (secret: string): string => encryptJSON({ s: secret });
const dec = (blob: string | null | undefined): string | null => {
  if (!blob) return null;
  try {
    return decryptJSON<{ s: string }>(blob).s ?? null;
  } catch (e) {
    // Name only: the message of a JSON error quotes the decrypted text.
    log.error({ err: (e as Error).name }, 'two-step sign-in: stored secret cannot be read');
    return null;
  }
};

/** Constant-ish verify of a raw base32 secret against a submitted code. */
export function verifyTotpSecret(secret: string | null, token: string | null | undefined): boolean {
  if (!secret || !token) return false;
  try { return authenticator.verify({ token: String(token).replace(/\s+/g, ''), secret }); }
  catch { return false; }
}

/** Absolute 30s step the token matches for `secret` (±window), or null. */
export function matchTotpStep(secret: string | null, token: string | null | undefined): number | null {
  if (!secret || !token) return null;
  try {
    const delta = authenticator.checkDelta(String(token).replace(/\s+/g, ''), secret);
    if (delta === null || delta === undefined) return null;
    return Math.floor(Date.now() / 1000 / 30) + delta; // otplib default step = 30s
  } catch {
    return null;
  }
}

/**
 * F15: verify a LOGIN code against the user's active secret AND consume it.
 * The matched step must be strictly newer than the last accepted one; the
 * conditional updateMany makes the claim atomic, so a replayed (or concurrent
 * duplicate) code is refused even inside the ±1 step skew window.
 */
export async function consumeUserTotp(
  user: { id: string; totpSecret: string | null },
  token: string | null | undefined
): Promise<boolean> {
  const step = matchTotpStep(dec(user.totpSecret), token);
  if (step === null) return false;
  const claimed = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpLastStep: step },
  });
  return claimed.count === 1;
}

// ─── Guess limit, per account across all networks ───────────────────────────
// Counted only after the right password, so somebody without it cannot lock the owner
// out. The row lives in LoginLockout as `email|totp`: a sign-in, a password reset or a
// super admin's Unlock clears it (recordLoginSuccess). DB errors fail open, like 2fa.ts.
const TOTP_FREE_TRIES = 10;
const TOTP_COUNT_MS = 24 * 60 * 60_000;
const totpKey = (email: string) => `${email}|totp`;

/** Take one try before the code is checked: 10 in 24 hours, then one per lockout period. */
export async function claimTotpTry(email: string, lockoutMinutes: number): Promise<boolean> {
  const key = totpKey(email);
  const now = new Date();
  try {
    await prisma.loginLockout.deleteMany({ where: { email: key, firstFailureAt: { lt: new Date(now.getTime() - TOTP_COUNT_MS) } } });
    const { failures } = await prisma.loginLockout.upsert({
      where: { email: key },
      create: { email: key, failures: 1, firstFailureAt: now },
      update: { failures: { increment: 1 } },
    });
    if (failures < TOTP_FREE_TRIES) return true;
    // Whoever moves lockedUntil gets the try, so parallel guesses cannot share one.
    const won = await prisma.loginLockout.updateMany({
      where: { email: key, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
      data: { lockedUntil: new Date(now.getTime() + Math.max(1, lockoutMinutes) * 60_000) },
    });
    return won.count === 1;
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'authenticator limit failed; failing open');
    return true;
  }
}

/** Milliseconds until the next authenticator try is allowed (0 = now). */
export async function totpWaitMs(email: string): Promise<number> {
  try {
    const row = await prisma.loginLockout.findUnique({ where: { email: totpKey(email) } });
    return Math.max(0, (row?.lockedUntil?.getTime() ?? 0) - Date.now());
  } catch {
    return 0;
  }
}

export function isTotpEnrolled(user: { totpEnabledAt: Date | null }): boolean {
  return !!user.totpEnabledAt;
}

/** Mint a pending secret + QR (data URL) for enrollment. Overwrites any prior pending. */
export async function startEnrollment(
  userId: string,
  accountLabel: string
): Promise<{ otpauth: string; qr: string; secret: string }> {
  const secret = authenticator.generateSecret();
  const otpauth = authenticator.keyuri(accountLabel || userId, ISSUER, secret);
  const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 220 });
  await prisma.user.update({ where: { id: userId }, data: { totpPendingSecret: enc(secret) } });
  return { otpauth, qr, secret };
}

/** Verify the first code against the pending secret; promote pending → active. */
export async function confirmEnrollment(userId: string, code: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { totpPendingSecret: true } });
  const pending = dec(u?.totpPendingSecret ?? null);
  if (!pending || !verifyTotpSecret(pending, code)) return false;
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: enc(pending), totpPendingSecret: null, totpEnabledAt: new Date() },
  });
  return true;
}

/** Super-admin reset — clears TOTP (and recovery codes) so the user must re-enroll on next login. */
export async function resetUserTotp(userId: string): Promise<void> {
  await prisma.totpRecoveryCode.deleteMany({ where: { userId } });
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null },
  });
}

// ─── Recovery codes (lost-authenticator self-service) ───────────────────────
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_COUNT = 10;

function normaliseRecoveryCode(code: string): string {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(`totp-recovery:${normaliseRecoveryCode(code)}`).digest('hex');
}
/** `XXXXX-XXXXX` (10 symbols, ~49 bits). A 6-digit TOTP code never matches. */
export function isRecoveryCodeFormat(code: string): boolean {
  return /^[A-Z2-9]{10}$/.test(normaliseRecoveryCode(code)) && !/^\d+$/.test(normaliseRecoveryCode(code));
}

/**
 * Replace the user's recovery codes with a fresh set and return the plaintext
 * codes — the ONLY time they exist outside the user's hands (hashes stored).
 */
export async function generateRecoveryCodes(userId: string): Promise<string[]> {
  const codes: string[] = [];
  while (codes.length < RECOVERY_CODE_COUNT) {
    const c = randomStringFromAlphabet(RECOVERY_ALPHABET, 10);
    const code = `${c.slice(0, 5)}-${c.slice(5)}`;
    if (!codes.includes(code)) codes.push(code);
  }
  await prisma.$transaction(async (tx) => {
    await tx.totpRecoveryCode.deleteMany({ where: { userId } });
    await tx.totpRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) });
  });
  return codes;
}

/** Atomically use one recovery code. True only the first time a valid code is used. */
export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  if (!isRecoveryCodeFormat(code)) return false;
  const used = await prisma.totpRecoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  });
  return used.count === 1;
}
