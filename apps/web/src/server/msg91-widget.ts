/**
 * MSG91 OTP Widget — server-side verification.
 *
 * Model: the browser widget (SecureOTPWidgetJOG7) sends the OTP across
 * SMS/WhatsApp/Voice/Email and, once the user enters the correct code, hands the
 * frontend a signed JWT "access-token". Our server confirms that token with
 * MSG91 and derives the verified phone from it — the client's claimed phone is
 * never trusted on its own.
 *
 * Enabled only when the widget env is present, so the app safely falls back to
 * the built-in OTP flow until you configure it.
 *   NEXT_PUBLIC_MSG91_WIDGET_ID     — widget id (public, used by the browser SDK)
 *   NEXT_PUBLIC_MSG91_WIDGET_TOKEN  — widget tokenAuth (public, used by the SDK)
 *   MSG91_AUTHKEY                   — account AuthKey (SECRET, server-only)
 */
const VERIFY_URL = 'https://control.msg91.com/api/v5/widget/verifyAccessToken';

export function msg91WidgetEnabled(): boolean {
  return !!(process.env.NEXT_PUBLIC_MSG91_WIDGET_ID && process.env.NEXT_PUBLIC_MSG91_WIDGET_TOKEN);
}

/** Normalise to +<countrycode><number>. Bare 10-digit numbers get +91. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = String(raw).replace(/[^\d]/g, '');
  if (!d) return null;
  if (d.length === 10) d = '91' + d;
  return '+' + d;
}

/**
 * Verify a widget access-token. Returns the phone taken ONLY from the
 * MSG91-verified response.
 *
 * H23: previously the phone was read from the widget JWT payload (which is
 * parsed, never signature-checked, so attacker-controlled) and fell back to the
 * client-supplied `claimedPhone`. An attacker could complete the widget with
 * their own number then call signIn('msg91-widget', { accessToken, phone:
 * '<victim>' }) and be logged in as the victim. The phone now comes solely from
 * MSG91's verify response; `claimedPhone` is at most a cross-check that must
 * equal the verified phone, and we fail closed otherwise.
 *
 * MSG91's verifyAccessToken expects the AuthKey in the request HEADER; some SDK
 * builds also read it from the body. We send both to be robust, and log the
 * exact response (status + type + message, never the token/authkey) so a failed
 * verify is diagnosable from the server logs.
 */
export async function verifyWidgetAccessToken(
  token: string,
  claimedPhone?: string | null
): Promise<{ ok: boolean; phone: string | null }> {
  // H26: canonical credential is MSG91_AUTH_KEY; fall back to the legacy
  // MSG91_AUTHKEY so an existing deploy on the old name keeps working.
  const authkey = process.env.MSG91_AUTH_KEY ?? process.env.MSG91_AUTHKEY;
  if (!authkey || !token) {
    console.warn(`[msg91-widget] verify skipped: authkey=${authkey ? 'set' : 'MISSING'} tokenLen=${token ? token.length : 0}`);
    return { ok: false, phone: null };
  }
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authkey },
      body: JSON.stringify({ authkey, 'access-token': token }),
    });
    const rawText = await res.text().catch(() => '');
    type VerifyResp = { type?: string; message?: string; mobile?: string; identifier?: string };
    let data: VerifyResp | null = null;
    try { data = rawText ? (JSON.parse(rawText) as VerifyResp) : null; } catch { data = null; }
    const ok = res.ok && data?.type === 'success';
    console.warn(
      `[msg91-widget] verify status=${res.status} ok=${ok} type=${data?.type ?? 'n/a'} ` +
      `msg=${String(data?.message ?? rawText).slice(0, 160).replace(/\d{6,}/g, '***')} tokenLen=${token.length}`,
    );
    if (!ok) return { ok: false, phone: null };
    // H23: phone comes ONLY from MSG91's verified response. For verifyAccessToken
    // the mobile is returned as `mobile`/`identifier`, or as `message` when that
    // is itself a bare number. Never the token payload, never claimedPhone.
    const msg = String(data?.message ?? '').trim();
    // The country code must be there: guessing it would turn a foreign 10-digit number,
    // or the digits in an email identifier, into somebody's Indian mobile.
    const indian = /^\+?(91[6-9]\d{9})$/.exec(String(data?.mobile ?? data?.identifier ?? msg).trim());
    const verified = indian ? `+${indian[1]}` : null;
    if (!verified) {
      console.warn('[msg91-widget] verified token but no +91 mobile in response body — refusing');
      return { ok: false, phone: null };
    }
    // If the client sent a phone, it must equal the verified one (mismatch = takeover attempt).
    if (claimedPhone && normalizePhone(claimedPhone) !== verified) {
      console.warn('[msg91-widget] claimedPhone does not match the verified phone — refusing');
      return { ok: false, phone: null };
    }
    return { ok: true, phone: verified };
  } catch (e) {
    console.warn(`[msg91-widget] verify error: ${(e as Error)?.message || String(e)}`);
    return { ok: false, phone: null };
  }
}

/**
 * Codes that our own server asks for (rider app and rider pages): https://docs.msg91.com/otp-widget.
 * They use a second login box in MSG91 without captcha, which server calls do not support. Its id,
 * MSG91_SERVER_WIDGET_ID, must stay on the server: the widget token is public, so whoever knows the id
 * could send texts around the limits in otp.ts.
 */
const WIDGET_API = 'https://control.msg91.com/api/v5/widget';

export function msg91ServerWidgetEnabled(): boolean {
  return !!(process.env.MSG91_SERVER_WIDGET_ID && (process.env.MSG91_AUTH_KEY ?? process.env.MSG91_AUTHKEY));
}

async function callServerWidget(path: string, body: Record<string, string>): Promise<string | null> {
  try {
    const res = await fetch(`${WIDGET_API}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authkey: (process.env.MSG91_AUTH_KEY ?? process.env.MSG91_AUTHKEY)! },
      body: JSON.stringify({ widgetId: process.env.MSG91_SERVER_WIDGET_ID, ...body }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json()) as { type?: string; message?: unknown; invisibleVerified?: boolean };
    if (res.ok && data.type === 'success' && !data.invisibleVerified && typeof data.message === 'string' && data.message) return data.message;
    console.warn(`[msg91-widget] ${path} status=${res.status} type=${data.type ?? 'n/a'} msg=${String(data.message ?? '').slice(0, 120).replace(/\d{4,}/g, '***')}`);
  } catch (e) {
    console.warn(`[msg91-widget] ${path} error: ${(e as Error).name}`);
  }
  return null;
}

/** Sends a code to +91…; returns MSG91's request id, or null when MSG91 did not take it. */
export function sendServerWidgetOtp(phone: string): Promise<string | null> {
  return callServerWidget('sendOtp', { identifier: phone.replace(/\D/g, '') });
}

/** True only when MSG91 confirms the code and that it belongs to this number. */
export async function verifyServerWidgetOtp(reqId: string, code: string, phone: string): Promise<boolean> {
  const token = await callServerWidget('verifyOtp', { reqId, otp: code });
  return !!token && (await verifyWidgetAccessToken(token, phone)).ok;
}
