/**
 * OTP issuance and verification — with abuse protection.
 *
 * Limits (India SMS-cost defensive defaults  all env-overridable):
 *   - OTP length 6, expiry 5 min
 *   - Resend cooldown: 45s between consecutive sends to the same phone
 *   - Per-phone: max 10 OTPs/hour, max 20 OTPs/day
 *   - Per-IP:    max 40 OTPs/hour, max 100 OTPs/day (an IPv6 /64 counts as one IP)
 *   - Per-OTP:   max 5 failed verify attempts → invalidate
 *   - Lockout:   30 minutes after repeated failures
 *   - Platform:  SMS_DAILY_BUDGET hard ceiling so a bug can't drain SMS credit
 *                (sends that failed do not count)
 *
 * Env overrides — handy for staging, load tests, demos, etc.:
 *   OTP_RATE_LIMITS_DISABLED=true → skip ALL abuse limits (only resend cooldown
 *                                    + lockout still apply). The default is
 *                                    OFF, so production stays protected.
 *   OTP_MAX_PER_HOUR_PHONE        → override the 10/hr per-phone cap
 *   OTP_MAX_PER_DAY_PHONE         → override the 20/day per-phone cap
 *   OTP_MAX_PER_HOUR_IP           → override the 40/hr per-IP cap
 *   OTP_MAX_PER_DAY_IP            → override the 100/day per-IP cap
 *   SMS_DAILY_BUDGET              → override the 1000/day platform cap
 *
 * A production build returns or logs a code only when DEMO_MODE=true (a demo
 * deployment). Without it the stored otpMode and OTP_* variables cannot switch
 * that on, and a send that no provider accepted is an error, never "sent".
 *
 * Demo mode (OTP_DEMO_MODE / OTP_DEBUG_LOG): rate limits are AUTOMATICALLY
 * skipped  there's no real SMS leaving the system, so 'abuse protection'
 * makes no sense and just breaks the demo experience. The resend cooldown +
 * lockout still apply (good UX guards, no SMS cost involved).
 *
 * Counters live in OtpAttempt; one row per phone+purpose, updated on each call.
 */
import argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { prisma } from './db';
import { notify } from './notifications';
import { log } from './log';
import { getPlatformSecurity, setPlatformSecurity } from './2fa';
import type { Role } from '@prisma/client';
import { findActiveTestAccount } from './test-accounts';
import { maskPhone, toIndianMobileE164 } from './phone';
import { ipLimitKey } from './http/client-ip';
import { msg91ServerWidgetEnabled, sendServerWidgetOtp, verifyServerWidgetOtp } from './msg91-widget';
/** Parse a positive integer env var with a default. Tolerant of empty/NaN. */
function envInt(name: string, dflt: number): number {
  const raw = process.env[name];
  if (raw == null || raw === '') return dflt;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
}
const OTP_TTL_MS         = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 45 * 1000;
const MAX_OTP_PER_HOUR_PHONE = envInt('OTP_MAX_PER_HOUR_PHONE', 10);
const MAX_OTP_PER_DAY_PHONE  = envInt('OTP_MAX_PER_DAY_PHONE',  20);
const MAX_OTP_PER_HOUR_IP    = envInt('OTP_MAX_PER_HOUR_IP',    40);
const MAX_OTP_PER_DAY_IP     = envInt('OTP_MAX_PER_DAY_IP',     100);
const MAX_FAILED_VERIFY      = 5;
/** Marks OtpToken.codeHash as the request id of a code that MSG91 made. */
const WIDGET_REF = 'msg91-widget:';
const LOCKOUT_MS             = 30 * 60 * 1000;
/** A 4-digit code is easier to guess, so a number with this many tries in a day gets no more of them. */
const MAX_TRIES_PER_DAY_SHORT = 20;
const SMS_DAILY_BUDGET       = envInt('SMS_DAILY_BUDGET',     1000); // total SMS the platform will send today
const IS_PROD = process.env.NODE_ENV === 'production';
/** The only gate for showing or logging a code: any non-production build, or a demo deployment. */
const CODES_MAY_SURFACE = !IS_PROD || process.env.DEMO_MODE === 'true';
/** Never on the live site. */
const RATE_LIMITS_DISABLED = process.env.OTP_RATE_LIMITS_DISABLED === 'true' && CODES_MAY_SURFACE;
// Is a REAL SMS provider configured? (anything other than the no-op "mock")
// F12: same setting the dispatcher reads — NOTIFIER_SMS, legacy alias SMS_PROVIDER.
const SMS_PROVIDER = (process.env.NOTIFIER_SMS || process.env.SMS_PROVIDER || 'mock').toLowerCase().trim();
const SMS_IS_REAL = SMS_PROVIDER !== '' && SMS_PROVIDER !== 'mock';
// Real WhatsApp provider for login codes? (Meta Cloud API or Twilio WhatsApp. `msg91` sends the phone order link only.)
const WHATSAPP_PROVIDER = (process.env.NOTIFIER_WHATSAPP || 'mock').toLowerCase().trim();
const WHATSAPP_IS_REAL = !['', 'mock', 'msg91'].includes(WHATSAPP_PROVIDER);
// Any real delivery channel means surfacing codes would leak real users' OTPs.
const DELIVERY_IS_REAL = SMS_IS_REAL || WHATSAPP_IS_REAL;
// OTP delivery channel(s). Default 'sms' preserves prior behaviour. Options:
//   sms | whatsapp | whatsapp_then_sms | sms_then_whatsapp | both
const OTP_CHANNEL = (process.env.OTP_CHANNEL ?? 'sms').toLowerCase().trim();
// Demo mode: deliberately surface OTP codes (in the API response + server log)
// so you can run a live demo before buying an SMS gateway. Opt-in via
// OTP_DEMO_MODE=true; the legacy OTP_DEBUG_LOG=true is honoured as an alias so
// existing demo deployments keep working.
const OTP_DEMO_MODE =
  process.env.OTP_DEMO_MODE === 'true' || process.env.OTP_DEBUG_LOG === 'true';
// ── Plug-and-play safety guard ──────────────────────────────────────────────
// Surfacing codes is fine while there are no real users (mock SMS). But the
// moment a REAL provider is configured, surfacing would leak genuine users'
// OTPs  a full account-takeover vector. So we HARD-FAIL at boot on that exact
// misconfiguration: real provider + demo surfacing both on. The plug-and-play
// switch to production is therefore: set NOTIFIER_SMS=<provider> (+ creds) and
// set OTP_DEMO_MODE=false (remove OTP_DEBUG_LOG) — codes stop surfacing
// automatically; no code change needed.
if (DELIVERY_IS_REAL && OTP_DEMO_MODE) {
  const which = SMS_IS_REAL ? `NOTIFIER_SMS=${SMS_PROVIDER}` : `NOTIFIER_WHATSAPP=${WHATSAPP_PROVIDER}`;
  throw new Error(
    `OTP demo mode is enabled (OTP_DEMO_MODE/OTP_DEBUG_LOG) while a real delivery provider ` +
      `(${which}) is configured. This would leak real users' OTP codes. ` +
      `Set OTP_DEMO_MODE=false and remove OTP_DEBUG_LOG before going live.`
  );
}
// Loud, repeated reminder when demo mode is live in production (mock SMS). This
// is acceptable ONLY for a pre-launch demo with no real users.
if (IS_PROD && OTP_DEMO_MODE && !CODES_MAY_SURFACE) {
  log.error('[otp] OTP_DEMO_MODE/OTP_DEBUG_LOG ignored: this is a production build without DEMO_MODE=true.');
} else if (IS_PROD && OTP_DEMO_MODE) {
  log.warn(
    '[otp] DEMO MODE ACTIVE  OTP codes are surfaced in API responses/logs (no real SMS gateway). ' +
      'Configure NOTIFIER_SMS + set OTP_DEMO_MODE=false before launch.'
  );
}
// Boot log: surface the active rate-limit policy ONCE so a quick `pm2 logs`
// tells you whether limits are on, off, or in demo bypass — without diving
// into source.
{
  const policy = OTP_DEMO_MODE && CODES_MAY_SURFACE
    ? 'DEMO BYPASS (codes surfaced, abuse limits skipped)'
    : RATE_LIMITS_DISABLED
      ? 'DISABLED (OTP_RATE_LIMITS_DISABLED=true — staging escape hatch)'
      : `phone ${MAX_OTP_PER_HOUR_PHONE}/hr ${MAX_OTP_PER_DAY_PHONE}/day · ip ${MAX_OTP_PER_HOUR_IP}/hr ${MAX_OTP_PER_DAY_IP}/day · platform ${SMS_DAILY_BUDGET}/day`;
  log.info(`[otp] rate-limit policy: ${policy}`);
}
function genCode(digits: 4 | 6): string {
  // H22: use a CSPRNG. Math.random() (V8 xorshift128+) is predictable from a run
  // of outputs an attacker can mint for their own number. randomInt's upper bound
  // is exclusive → every code of that length without a leading zero, unbiased.
  return String(randomInt(10 ** (digits - 1), 10 ** digits));
}

export type OtpMode = 'demo' | 'production';

/** C9: whether a real SMS/WhatsApp delivery provider is configured. When true,
 * demo mode (which surfaces OTP codes) must never be active regardless of what
 * the DB otpMode says. */
export function realOtpDeliveryConfigured(): boolean {
  return DELIVERY_IS_REAL;
}

/** False when no code can reach anyone: nothing to deliver with, and codes may not be shown. */
export function otpSendConfigured(): boolean {
  return CODES_MAY_SURFACE || DELIVERY_IS_REAL || msg91ServerWidgetEnabled()
    || !!((process.env.MSG91_AUTH_KEY ?? process.env.MSG91_AUTHKEY) && msg91TemplateId());
}

/** Whether demo mode may be switched on at all in this deployment. */
export function otpDemoAllowed(): boolean {
  return CODES_MAY_SURFACE && !DELIVERY_IS_REAL;
}

export async function getOtpMode(): Promise<OtpMode> {
  // Decided before the settings are read, so unreadable settings cannot change it.
  if (!CODES_MAY_SURFACE) return 'production';
  let mode: OtpMode = OTP_DEMO_MODE ? 'demo' : 'production';
  try {
    const cfg = await getPlatformSecurity();
    const m = (cfg as Record<string, unknown>).otpMode;
    if (m === 'demo' || m === 'production') mode = m;
  } catch { /* fall through to the env default */ }
  // C9: the boot guard only inspects env, but getOtpMode resolves from the DB,
  // which takes precedence and is flippable at runtime from /platform/security.
  // Enforce the same invariant at the point of use: a real provider forbids
  // demo, so live OTP codes can never be surfaced by toggling the DB value.
  if (mode === 'demo' && DELIVERY_IS_REAL) {
    log.error(
      '[otp] ignoring otpMode=demo: a real SMS/WhatsApp provider is configured; ' +
        'forcing production mode so live OTP codes are not surfaced.'
    );
    return 'production';
  }
  return mode;
}

export async function setOtpMode(mode: OtpMode): Promise<OtpMode> {
  const m: OtpMode = mode === 'production' ? 'production' : 'demo';
  // C9: refuse to persist demo mode while a real provider is configured.
  if (m === 'demo' && DELIVERY_IS_REAL) {
    throw new Error(
      'Cannot enable OTP demo mode while a real SMS/WhatsApp provider is configured — ' +
        'it would surface live OTP codes in API responses and logs.'
    );
  }
  if (m === 'demo' && !CODES_MAY_SURFACE) {
    throw new Error('OTP demo mode is only available on a demo deployment (DEMO_MODE=true).');
  }
  await setPlatformSecurity({ otpMode: m } as unknown as Parameters<typeof setPlatformSecurity>[0]);
  return m;
}

/** SendOTP template: MSG91_TEMPLATE_ID, else the documented MSG91_DLT_TEMPLATE_ID. */
function msg91TemplateId(): string | undefined {
  return process.env.MSG91_TEMPLATE_ID || process.env.MSG91_DLT_TEMPLATE_ID;
}

async function sendMsg91OtpDirect(phone: string, code: string): Promise<boolean> {
  // H26: canonical credential is MSG91_AUTH_KEY (the spelling in the deploy
  // production example, both deploy docs, and the notifier). Fall back to the
  // legacy MSG91_AUTHKEY so an existing deploy setting the old name keeps working.
  const authkey = process.env.MSG91_AUTH_KEY ?? process.env.MSG91_AUTHKEY;
  if (!authkey) { log.error('[otp] MSG91_AUTH_KEY missing; cannot send production OTP'); return false; }
  // Without a template MSG91 answers "success" and then never sends the text.
  const templateId = msg91TemplateId();
  if (!templateId) { log.error('[otp] no MSG91 template id; MSG91 would accept this code and never send it'); return false; }
  const mobile = phone.replace(/[^0-9]/g, '');
  try {
    const params = new URLSearchParams({ otp_expiry: '5', mobile, otp: code, template_id: templateId });
    const res = await fetch(`https://control.msg91.com/api/v5/otp?${params.toString()}`, {
      method: 'POST',
      headers: { authkey, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const t = await res.text();
    const ok = res.ok && t.replace(/\s/g, '').toLowerCase().includes('"type":"success"');
    if (ok) log.info({ phone: maskPhone(phone) }, '[otp] MSG91 SendOTP ok');
    else log.error({ status: res.status, body: t.slice(0, 200) }, '[otp] MSG91 SendOTP failed');
    return ok;
  } catch (e) {
    log.error({ err: (e as Error).message }, '[otp] MSG91 SendOTP error');
    return false;
  }
}

/**
 * Send the OTP over the configured channel(s). `meta.otpCode` lets the WhatsApp
 * template adapter drop the code into an Authentication-template parameter. In
 * demo/mock mode every channel resolves to the mock adapter (code still
 * surfaced via devCode), so this is a no-op change for demos.
 */
async function deliverOtp(phone: string, code: string, demo: boolean): Promise<{ ok: boolean }> {
  // H25: return the real delivery outcome instead of discarding it. The notifier
  // falls through to a mock that reports ok:true when no provider key is set, so
  // the caller (sendOtp) must decide — in production with a real provider a
  // non-ok send is a hard failure, not a silent "sent".
  if (demo) return { ok: true };
  if (await sendMsg91OtpDirect(phone, code)) return { ok: true };
  const body = `Your verification code is ${code}. It expires in 5 minutes.`;
  const meta = { otpCode: code };
  const sms = () => notify.sms({ to: phone, body, template: 'otp.login', meta });
  const wa = () => notify.whatsapp({ to: phone, body, template: 'otp.login', meta });
  switch (OTP_CHANNEL) {
    case 'whatsapp': {
      const r = await wa();
      return { ok: Boolean(r?.ok) };
    }
    case 'both': {
      const rs = await Promise.allSettled([wa(), sms()]);
      return { ok: rs.some((x) => x.status === 'fulfilled' && Boolean(x.value?.ok)) };
    }
    case 'whatsapp_then_sms': {
      const r = await wa();
      if (r?.ok) return { ok: true };
      const r2 = await sms();
      return { ok: Boolean(r2?.ok) };
    }
    case 'sms_then_whatsapp': {
      const r = await sms();
      if (r?.ok) return { ok: true };
      const r2 = await wa();
      return { ok: Boolean(r2?.ok) };
    }
    case 'sms':
    default: {
      const r = await sms();
      return { ok: Boolean(r?.ok) };
    }
  }
}
/** Friendly "in X" rendering for the rate-limit message. Avoids confusion
 *  like "Try tomorrow" when the counter is a rolling 24h window — we tell
 *  the user the actual time remaining instead. */
function humanWait(seconds: number): string {
  if (seconds < 90) return `${seconds}s`;
  if (seconds < 60 * 60) return `${Math.ceil(seconds / 60)} min`;
  const hours = Math.ceil(seconds / 3600);
  return hours === 1 ? '1 hour' : `${hours} hours`;
}
/**
 * Callers historically pass lowercase strings ('login', 'phone_verify', etc.).
 * Map them onto the OtpPurpose enum we now use on OtpAttempt. OtpToken still
 * stores a free-form purpose string for back-compat, so we use the lowercase
 * key there and the enum key for OtpAttempt.
 */
function normalizePurposeEnum(raw: string | undefined): 'LOGIN' | 'PHONE_VERIFY' | 'RESET_PASSWORD' {
  const k = (raw ?? 'login').toUpperCase();
  if (k === 'PHONE_VERIFY') return 'PHONE_VERIFY';
  if (k === 'RESET_PASSWORD') return 'RESET_PASSWORD';
  return 'LOGIN';
}
export class OtpRateLimitedError extends Error {
  constructor(public retryAfterSeconds: number, message: string) { super(message); }
}
/** H25: thrown when a real provider could not deliver the OTP in production, so
 * the caller never reports a false "sent". */
export class OtpDeliveryError extends Error {}
/** The number is not an Indian mobile number, so no code can be sent. */
export class OtpInvalidPhoneError extends Error {
  constructor() { super('Enter a valid 10-digit Indian mobile number.'); }
}

/** One daily email to the super admins once half the SMS budget is used. Never blocks a send. */
async function alertBudgetHalfUsed(sent: number): Promise<void> {
  try {
    const { checkAndStamp, recipientsForRestaurant } = await import('./alerts');
    const gate = await checkAndStamp('Platform', 'otp', 'sms.budget.half', { sent, budget: SMS_DAILY_BUDGET }, 24 * 60);
    if (gate.skipped) return;
    log.error({ sent, budget: SMS_DAILY_BUDGET }, '[otp] half of the daily SMS budget is used');
    for (const to of await recipientsForRestaurant(null)) {
      await notify.email({
        to,
        subject: 'Login code budget: half used',
        body: `${sent} of ${SMS_DAILY_BUDGET} login codes allowed in 24 hours have been sent. At the limit, no more codes go out. Check for abuse, or raise SMS_DAILY_BUDGET.`,
        template: 'otp.budget',
      });
    }
  } catch (e) {
    log.error({ err: (e as Error).message }, '[otp] budget alert failed');
  }
}
/**
 * Request an OTP. Throws `OtpRateLimitedError` if any of the limits are tripped.
 * `ipAddress` is required in production paths so the per-IP throttle works.
 */
export async function sendOtp(args: {
  phone: string;
  purpose?: string;
  ipAddress?: string;
  /** Which test-account roles may get the code on screen (default: CUSTOMER). */
  testAccountRoles?: Role[];
  /** Rider pages and the rider app from 1.2.1 ask for 4. Rider app 1.2.0 and older take only 6. */
  digits?: 4 | 6;
}): Promise<{ ok: true; devCode?: string; testAccount?: true }> {
  // One spelling per number before any cooldown, cap or row, so "+91 98…" and "98…" share a counter.
  const phone = toIndianMobileE164(args.phone);
  if (!phone) throw new OtpInvalidPhoneError();
  const purposeEnum = normalizePurposeEnum(args.purpose);
  // H20: canonicalize the purpose used for OtpToken storage AND every cooldown /
  // count query. Previously the raw free-form string was used, so rotating it
  // ('login','login1','LOGIN',…) minted a fresh counter bucket each time and
  // bypassed the 45s cooldown and the per-phone hour/day caps. Lowercasing the
  // enum keeps the stored format compatible with existing rows.
  const purpose = purposeEnum.toLowerCase();
  const demo = (await getOtpMode()) === 'demo';
  const ipKey = args.ipAddress ? ipLimitKey(args.ipAddress) : null;
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const dayAgo  = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  // ── Per-phone tracker (one row per phone/purpose)
  const trackerId = `${phone}:${purposeEnum}`;
  const tracker = await prisma.otpAttempt.upsert({
    where: { id: trackerId },
    update: {},
    create: {
      id: trackerId,
      phone,
      purpose: purposeEnum as any,
      ipAddress: args.ipAddress
    }
  });
  // Hard lockout?
  if (tracker.lockedUntil && tracker.lockedUntil > now) {
    const wait = Math.ceil((+tracker.lockedUntil - +now) / 1000);
    throw new OtpRateLimitedError(wait, `Too many attempts. Try again in ${Math.ceil(wait / 60)} min.`);
  }
  // Resend cooldown  compare with the latest OtpToken creation
  const latest = await prisma.otpToken.findFirst({
    where: { phone, purpose },
    orderBy: { createdAt: 'desc' }
  });
  if (latest && now.getTime() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (now.getTime() - latest.createdAt.getTime())) / 1000);
    throw new OtpRateLimitedError(wait, `Please wait ${wait}s before requesting another code.`);
  }
  // ── Abuse-protection limits ────────────────────────────────────────────────
  // Skipped when:
  //   • OTP_DEMO_MODE is on — no real SMS leaves the system, so abuse
  //     protection is meaningless and only breaks the demo experience.
  //   • OTP_RATE_LIMITS_DISABLED=true — explicit escape hatch for staging,
  //     load tests, etc. Production should NEVER set this.
  // Resend cooldown + lockout still apply above; those are UX guards (not SMS
  // cost guards) and stay on in every environment.
  if (!demo && !RATE_LIMITS_DISABLED) {
    // Per-phone window limits
    const sentInLastHour = await prisma.otpToken.count({ where: { phone, purpose, createdAt: { gte: hourAgo } } });
    if (sentInLastHour >= MAX_OTP_PER_HOUR_PHONE) {
      // Figure out when the oldest in-window code drops out — that's the real
      // retry-after, not a flat 60 minutes.
      const oldestInHour = await prisma.otpToken.findFirst({
        where: { phone, purpose, createdAt: { gte: hourAgo } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const wait = oldestInHour
        ? Math.max(60, Math.ceil((oldestInHour.createdAt.getTime() + 60 * 60 * 1000 - now.getTime()) / 1000))
        : 60 * 60;
      throw new OtpRateLimitedError(wait, `Too many code requests this hour. Try again in ${humanWait(wait)}.`);
    }
    const sentInLastDay = await prisma.otpToken.count({ where: { phone, purpose, createdAt: { gte: dayAgo } } });
    if (sentInLastDay >= MAX_OTP_PER_DAY_PHONE) {
      const oldestInDay = await prisma.otpToken.findFirst({
        where: { phone, purpose, createdAt: { gte: dayAgo } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const wait = oldestInDay
        ? Math.max(60, Math.ceil((oldestInDay.createdAt.getTime() + 24 * 60 * 60 * 1000 - now.getTime()) / 1000))
        : 24 * 60 * 60;
      throw new OtpRateLimitedError(wait, `Daily code limit reached. Try again in ${humanWait(wait)}.`);
    }
    if (args.digits === 4) {
      const tries = await prisma.otpToken.aggregate({ where: { phone, purpose, createdAt: { gte: dayAgo }, attempts: { gt: 0 } }, _sum: { attempts: true } });
      if ((tries._sum.attempts ?? 0) >= MAX_TRIES_PER_DAY_SHORT) {
        throw new OtpRateLimitedError(24 * 60 * 60, 'Too many codes were tried for this number today. Try again tomorrow.');
      }
    }
    // Per-IP window limit
    if (ipKey) {
      const sentByIp = await prisma.otpToken.count({ where: { ipAddress: ipKey, createdAt: { gte: hourAgo } } });
      if (sentByIp >= MAX_OTP_PER_HOUR_IP) {
        throw new OtpRateLimitedError(60 * 60, 'Too many requests from this network. Try again in an hour.');
      }
      const sentByIpToday = await prisma.otpToken.count({ where: { ipAddress: ipKey, createdAt: { gte: dayAgo } } });
      if (sentByIpToday >= MAX_OTP_PER_DAY_IP) {
        throw new OtpRateLimitedError(60 * 60, 'Too many requests from this network today. Please try again later.');
      }
    }
    // Platform-wide SMS daily budget  flat ceiling so a bug can't drain SMS credit
    const sentTodayAll = await prisma.otpToken.count({ where: { createdAt: { gte: dayAgo }, attempts: { gte: 0 } } }); // -1 = the send failed
    if (sentTodayAll >= SMS_DAILY_BUDGET) {
      log.error({ sentTodayAll, SMS_DAILY_BUDGET }, 'SMS daily budget reached  refusing further OTPs');
      throw new OtpRateLimitedError(60 * 60, 'Verification temporarily unavailable. Please try again later.');
    }
    if (sentTodayAll + 1 >= SMS_DAILY_BUDGET / 2) void alertBudgetHalfUsed(sentTodayAll + 1);
  }
  // ── Issue
  const code = genCode(args.digits ?? 6);
  const codeHash = await argon2.hash(code);
  // Invalidate prior outstanding OTPs
  await prisma.otpToken.updateMany({
    where: { phone, purpose, consumedAt: null },
    data: { consumedAt: now }
  });
  const [token] = await prisma.$transaction([
    prisma.otpToken.create({
      data: {
        phone,
        purpose,
        codeHash,
        ipAddress: ipKey,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS)
      }
    }),
    prisma.otpAttempt.update({
      where: { id: tracker.id },
      data: {
        sentCount: { increment: 1 },
        ipAddress: args.ipAddress ?? tracker.ipAddress
        // H21: do NOT reset `attempts` here. It is the failed-verify counter that
        // drives the 30-min lockout; resetting it on every send let an attacker
        // fail 4×, request a fresh code, and never trip the lockout. It is reset
        // only on a successful verify.
      }
    })
  ]);
  // A code nobody received is dead, and attempts = -1 keeps it out of the platform
  // budget. The row stays, so the cooldown and the phone and IP caps still count it.
  const sendFailed = async () => {
    await prisma.otpToken.update({ where: { id: token.id }, data: { consumedAt: new Date(), attempts: -1 } });
    return new OtpDeliveryError('Could not send the verification code right now. Please try again.');
  };
  // Pre-launch test customer (server/test-accounts.ts): never deliver to the
  // dummy number; where codes may be shown it is returned for the login screen,
  // elsewhere the send fails. Deleting
  // the test account turns this off at once.
  const testAccount = await findActiveTestAccount(phone, args.testAccountRoles);
  if (testAccount) {
    if (!CODES_MAY_SURFACE) throw await sendFailed();
    log.info({ userId: testAccount.id, purpose }, 'OTP issued for test account (shown on screen, not sent)');
    return { ok: true, devCode: code, testAccount: true };
  }
  // The MSG91 login box makes, sends and checks its own 4-digit code; the row keeps its request id instead of a hash.
  if (!demo && args.digits === 4 && msg91ServerWidgetEnabled()) {
    const reqId = await sendServerWidgetOtp(phone);
    if (!reqId) throw await sendFailed();
    await prisma.otpToken.update({ where: { id: token.id }, data: { codeHash: WIDGET_REF + reqId } });
    return { ok: true };
  }
  const delivery = await deliverOtp(phone, code, demo);
  // H25: never report a false "sent". In production a send no provider accepted
  // (including "no provider configured") is a hard error.
  if (!demo && IS_PROD && !delivery.ok) throw await sendFailed();
  // Surface the code only when it's safe to do so:
  //   - Demo mode (OTP_DEMO_MODE/OTP_DEBUG_LOG) with a mock SMS provider  the
  //     real-provider + demo combination is rejected at module load above, so
  //     reaching here in demo mode guarantees there are no real users to leak.
  //   - Local dev convenience (non-production), regardless of flag.
  // getOtpMode() never answers 'demo' in production without DEMO_MODE=true.
  if (demo) {
    log.info({ phone: maskPhone(phone), purpose, code }, 'OTP issued (demo mode  code surfaced)');
    return { ok: true, devCode: code };
  }
  if (!IS_PROD) {
    return { ok: true, devCode: code };
  }
  return { ok: true };
}
export async function verifyOtp(args: { phone: string; code: string; purpose?: string }): Promise<boolean> {
  const phone = toIndianMobileE164(args.phone);
  if (!phone) return false;
  // H20: use the same canonical purpose the token was stored under.
  const purposeEnum = normalizePurposeEnum(args.purpose);
  const purpose = purposeEnum.toLowerCase();
  const trackerId = `${phone}:${purposeEnum}`;
  const tracker = await prisma.otpAttempt.findUnique({ where: { id: trackerId } });
  if (tracker?.lockedUntil && tracker.lockedUntil > new Date()) return false;
  const token = await prisma.otpToken.findFirst({
    where: { phone, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }
  });
  if (!token) return false;
  // Claim one of the 5 guesses before the slow hash check, so parallel guesses cannot share one.
  const claim = await prisma.otpToken.updateMany({
    where: { id: token.id, consumedAt: null, attempts: { lt: MAX_FAILED_VERIFY } },
    data: { attempts: { increment: 1 } }
  });
  if (claim.count === 0) return false;
  const right = token.codeHash.startsWith(WIDGET_REF)
    ? await verifyServerWidgetOtp(token.codeHash.slice(WIDGET_REF.length), args.code, phone)
    : await argon2.verify(token.codeHash, args.code);
  if (right) {
    // Conditional, so one code signs in once.
    const used = await prisma.otpToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (used.count === 0) return false;
    // Reset failure counter on success
    if (tracker) await prisma.otpAttempt.update({ where: { id: trackerId }, data: { attempts: 0, lockedUntil: null } });
    return true;
  }
  if (tracker) {
    const { attempts } = await prisma.otpAttempt.update({ where: { id: trackerId }, data: { attempts: { increment: 1 } } });
    if (attempts >= MAX_FAILED_VERIFY) {
      await prisma.otpAttempt.update({ where: { id: trackerId }, data: { lockedUntil: new Date(Date.now() + LOCKOUT_MS) } });
    }
  }
  return false;
}
