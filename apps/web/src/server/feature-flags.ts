/**
 * Deployment summary for the platform system-health dashboard.
 *
 * Reports the settings delivery code ACTUALLY reads, so the operator sees the
 * truth (the old ENABLE_* "Phase 1" flags were never read anywhere and were
 * removed; SMS used to show SMS_PROVIDER ?? 'msg91' while delivery reads
 * NOTIFIER_SMS):
 *   - SMS:      NOTIFIER_SMS (legacy alias SMS_PROVIDER)   — server/notifications.ts, server/otp.ts
 *   - Email:    NOTIFIER_EMAIL (alias EMAIL_PROVIDER); plain SMTP when only SMTP_HOST is set
 *   - WhatsApp: NOTIFIER_WHATSAPP
 *   - Storage:  STORAGE_DRIVER ('s3' | local)             — server/storage.ts
 * Per-restaurant integration credentials override these env defaults.
 */

/** Also for 'mock', which only writes to the log. */
const NOT_CONFIGURED = 'Not set up: nothing is sent';

const provider = (v: string) => (v && v !== 'mock' ? v : NOT_CONFIGURED);

function env(...names: string[]): string {
  for (const n of names) {
    const v = (process.env[n] ?? '').toLowerCase().trim();
    if (v) return v;
  }
  return '';
}

export function deploymentSummary() {
  const email = env('NOTIFIER_EMAIL', 'EMAIL_PROVIDER') || ((process.env.SMTP_HOST ?? '').trim() ? 'smtp' : '');
  const sms = provider(env('NOTIFIER_SMS', 'SMS_PROVIDER'));
  const whatsapp = provider(env('NOTIFIER_WHATSAPP'));
  return {
    // Codes go out by MSG91 directly and only fall back to the order-message provider (server/otp.ts deliverOtp).
    loginCodes: env('MSG91_AUTH_KEY', 'MSG91_AUTHKEY') ? 'MSG91' : env('OTP_CHANNEL') === 'whatsapp' ? whatsapp : sms,
    deploymentMode: process.env.DEPLOYMENT_MODE ?? 'LOW_COST_SINGLE_VPS',
    storageProvider: env('STORAGE_DRIVER') === 's3' ? 's3' : 'local',
    smsProvider: sms,
    emailProvider: provider(email),
    whatsappProvider: whatsapp,
  };
}

/** Can the platform itself send email? */
export function canSendEmail(): boolean {
  return deploymentSummary().emailProvider !== NOT_CONFIGURED;
}
