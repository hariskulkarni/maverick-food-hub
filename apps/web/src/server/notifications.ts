/**
 * Notification dispatcher with pluggable adapters.
 *
 * Resolution order for any send():
 *   1. If `restaurantId` is passed, consult `IntegrationCredential` for that
 *      tenant (TWILIO_SMS / TWILIO_WHATSAPP / SMTP).
 *   2. Else, fall back to env (NOTIFIER_SMS=twilio, NOTIFIER_EMAIL=smtp, etc.;
 *      case-insensitive; SMS_PROVIDER / EMAIL_PROVIDER are legacy aliases).
 *   3. Else, mock — body is journaled to NotificationLog only. Outside
 *      production the mock reports ok:true; in production it reports ok:false
 *      (nothing was delivered) so the journal reads FAILED.
 *
 * SMS needs one approved DLT template per message (notifications/sms-templates.ts).
 * A message without one is journaled as FAILED ("Not sent: …"), never sent
 * under another message's template.
 *
 * Every send is journaled in `NotificationLog`; SENT means a provider accepted it.
 */

import { smtpTarget } from './smtp-host';
import { prisma } from './db';
import { log } from './log';
import { recordNotifyOutcome } from './observability/hooks';
import { getConfig } from './integrations';
import { sendMsg91 } from './notifications/msg91';
import { resolveSmsTemplate, type ResolvedSms } from './notifications/sms-templates';
import { sendMetaWhatsApp, type WhatsAppTemplate } from './notifications/meta-whatsapp';
import { sendMsg91WhatsApp } from './notifications/msg91-whatsapp';
import { sendFast2Sms } from './notifications/fast2sms';
import { sendTwoFactor } from './notifications/twofactor';
import { sendTextlocal } from './notifications/textlocal';
import { sendZohoSmtp } from './notifications/smtp-zoho';
import { sendBrevoSmtp } from './notifications/smtp-brevo';

/**
 * Safe wrapper around getConfig. The new India-friendly provider keys
 * (MSG91/FAST2SMS/TEXTLOCAL/ZOHO_SMTP/BREVO_SMTP) may not yet exist in the
 * generated Prisma IntegrationProvider enum, in which case the underlying
 * findUnique will throw an enum-validation error. Treat any throw as "not
 * configured" so the dispatcher can fall through to env / mock without
 * killing the order pipeline.
 */
async function safeGetConfig(restaurantId: string, provider: string): Promise<Record<string, string> | null> {
  try {
    return await getConfig(restaurantId, provider as any);
  } catch (e) {
    log.warn({ err: (e as Error).message, provider }, 'integration config lookup failed; treating as missing');
    return null;
  }
}

export type Channel = 'SMS' | 'WHATSAPP' | 'EMAIL' | 'PUSH';

interface SendArgs {
  to: string;
  body: string;
  subject?: string;
  /** Optional HTML alternative (SMTP email adapters only). */
  html?: string;
  template?: string;
  userId?: string | null;
  meta?: Record<string, unknown>;
  /** WhatsApp: an approved template to send instead of plain text. Never stored. */
  whatsappTemplate?: WhatsAppTemplate;
  /** When provided, prefer this restaurant's integration credentials. */
  restaurantId?: string;
}

/** `skipped`: no provider was asked (nothing configured, or no approved template). */
type SendResult = { ok: boolean; providerId?: string; error?: string; skipped?: boolean };

// ─── adapters ───────────────────────────────────────────────────────────────
/** Single-use credential links (password reset) must never reach logs / the journal. */
export function redactSecretLinks(template: string | undefined, text: string): string {
  if (template !== 'password-reset') return text;
  return text.replace(/token=[A-Za-z0-9_-]+/g, 'token=[redacted]');
}

/** OTP-template sends: the code must never reach a log line or the journal. */
function isOtpSend(args: SendArgs): boolean {
  return (args.template ?? '').startsWith('otp');
}
/** The restaurant reads this journal, so doorstep codes and customers' review links stay out of it too. */
function redactForStorage(args: SendArgs): string {
  if (isOtpSend(args)) return args.body.replace(/\d{4,8}/g, '••••');
  if (args.template === 'delivery.otp') return args.body.replace(/(code is )\d+/, '$1••••');
  return redactSecretLinks(args.template, args.body).replace(/\/rv\/[A-Za-z0-9_-]+/g, '/rv/[redacted]').replace(/\/pay\?t=[A-Za-z0-9_-]+/g, '/pay?t=[redacted]');
}

/** Provider env value, normalised (the dispatcher and otp.ts read the same way). */
function envProvider(...names: string[]): string {
  for (const n of names) {
    const v = (process.env[n] ?? '').toLowerCase().trim();
    if (v) return v;
  }
  return '';
}

async function sendMock(channel: Channel, args: SendArgs): Promise<SendResult> {
  log.info({ channel, to: args.to, template: args.template, body: redactForStorage(args), subject: args.subject }, '[notify mock]');
  // F12: in production nothing was delivered, so never report success — the
  // NotificationLog row must read FAILED and callers must see ok:false.
  if (process.env.NODE_ENV === 'production') {
    return { ok: false, skipped: true, error: `No ${channel} provider configured (mock notifier)` };
  }
  return { ok: true, providerId: `mock_${Date.now()}` };
}

async function sendTwilioSms(cfg: { accountSid: string; authToken: string; fromNumber: string }, args: SendArgs): Promise<SendResult> {
  try {
    const { default: twilio } = await import('twilio').catch(() => ({ default: null as any }));
    if (!twilio) return sendMock('SMS', args);
    const client = (twilio as any)(cfg.accountSid, cfg.authToken);
    const m = await client.messages.create({ from: cfg.fromNumber, to: args.to, body: args.body });
    return { ok: true, providerId: m.sid };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function sendTwilioWhatsApp(cfg: { accountSid: string; authToken: string; whatsappFrom: string }, args: SendArgs): Promise<SendResult> {
  try {
    const { default: twilio } = await import('twilio').catch(() => ({ default: null as any }));
    if (!twilio) return sendMock('WHATSAPP', args);
    const client = (twilio as any)(cfg.accountSid, cfg.authToken);
    const m = await client.messages.create({
      from: cfg.whatsappFrom.startsWith('whatsapp:') ? cfg.whatsappFrom : `whatsapp:${cfg.whatsappFrom}`,
      to: args.to.startsWith('whatsapp:') ? args.to : `whatsapp:${args.to}`,
      body: args.body
    });
    return { ok: true, providerId: m.sid };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function sendSmtp(cfg: { host: string; port: string; username: string; password: string; fromEmail: string; secure?: string; tls?: { servername: string } }, args: SendArgs): Promise<SendResult> {
  try {
    const { default: nodemailer } = await import('nodemailer').catch(() => ({ default: null as any }));
    if (!nodemailer) return sendMock('EMAIL', args);
    const port = Number(cfg.port);
    const transporter = (nodemailer as any).createTransport({
      host: cfg.host,
      tls: cfg.tls,
      port,
      secure: cfg.secure === 'true' || port === 465,
      requireTLS: port === 587,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: { user: cfg.username, pass: cfg.password }
    });
    // The text starts to flow only after the server accepted sender and recipient.
    let handedOver = false;
    transporter.use('stream', (mail: any, done: () => void) => {
      mail.message.processFunc((text: NodeJS.ReadableStream) => text.once('resume', () => { handedOver = true; }));
      done();
    });
    const send = () => transporter.sendMail({
      from: cfg.fromEmail,
      to: args.to,
      subject: args.subject || 'Notification',
      text: args.body,
      ...(args.html ? { html: args.html } : {})
    });
    const info = await send().catch(async (e: { code?: string; responseCode?: number }) => {
      // Once more, only when the mail cannot have gone out: a 4xx answer, or a connection lost before the text was sent.
      const temporary = e.responseCode
        ? e.responseCode >= 400 && e.responseCode < 500
        : !handedOver && ['ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS'].includes(e.code ?? '');
      if (!temporary) throw e;
      await new Promise((r) => setTimeout(r, 2000));
      return send();
    });
    return { ok: true, providerId: info.messageId };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// ─── resolution ─────────────────────────────────────────────────────────────
async function sendOnChannel(channel: Channel, args: SendArgs): Promise<SendResult> {
  // 1. Per-restaurant integration credentials.
  //    SMS priority order: MSG91 → FAST2SMS → TEXTLOCAL → TWILIO_SMS.
  //    EMAIL priority order: ZOHO_SMTP → BREVO_SMTP → SMTP.
  const sms: ResolvedSms = channel === 'SMS' ? resolveSmsTemplate(args.template, args.body) : { ok: false, error: '' };
  const smsSkipped = (): SendResult => ({ ok: false, skipped: true, error: sms.ok ? undefined : sms.error });
  if (args.restaurantId) {
    if (channel === 'SMS') {
      // A restaurant's own MSG91 / 2Factor / Fast2SMS-DLT account holds a single
      // template id, which cannot carry every message, so those fall through to
      // the platform sender for anything but an OTP.
      // 2Factor first — cheapest India SMS (~₹0.16). Per-tenant credentials
      // stored under the TWOFACTOR provider key. `safeGetConfig` swallows the
      // enum-validation error if TWOFACTOR isn't in the generated Prisma enum
      // yet (same pattern as the other India providers), so this is safe to
      // ship before the schema enum is updated.
      const tf = await safeGetConfig(args.restaurantId, 'TWOFACTOR');
      if (tf?.apiKey && isOtpSend(args)) {
        return sendTwoFactor({ apiKey: tf.apiKey, senderId: tf.senderId, templateName: tf.templateName }, args);
      }
      const f2s = await safeGetConfig(args.restaurantId, 'FAST2SMS');
      if (f2s?.apiKey && f2s.route !== 'dlt') {
        return sendFast2Sms({ apiKey: f2s.apiKey, senderId: f2s.senderId, route: f2s.route, messageId: f2s.messageId }, args);
      }
      const tl = await safeGetConfig(args.restaurantId, 'TEXTLOCAL');
      if (tl?.apiKey && tl?.senderId) {
        return sendTextlocal({ apiKey: tl.apiKey, senderId: tl.senderId }, args);
      }
      const twilio = await safeGetConfig(args.restaurantId, 'TWILIO_SMS');
      if (twilio?.accountSid && twilio?.authToken && twilio?.fromNumber) return sendTwilioSms(twilio as any, args);
    }
    if (channel === 'WHATSAPP') {
      // WhatsApp priority: Meta Cloud API (canonical WhatsApp Business API) →
      // Twilio WhatsApp.
      const meta = await safeGetConfig(args.restaurantId, 'META_WHATSAPP');
      if (meta?.phoneNumberId && meta?.accessToken) {
        return sendMetaWhatsApp({
          phoneNumberId: meta.phoneNumberId,
          accessToken: meta.accessToken,
          templateName: meta.templateName,
          templateLang: meta.templateLang,
          apiVersion: meta.apiVersion,
          copyCodeButton: meta.copyCodeButton,
        }, args);
      }
      const cfg = await safeGetConfig(args.restaurantId, 'TWILIO_WHATSAPP');
      if (cfg?.accountSid && cfg?.authToken && cfg?.whatsappFrom) return sendTwilioWhatsApp(cfg as any, args);
    }
    if (channel === 'EMAIL') {
      const zoho = await safeGetConfig(args.restaurantId, 'ZOHO_SMTP');
      if (zoho?.username && zoho?.password && zoho?.fromEmail) {
        return sendZohoSmtp(zoho as any, args);
      }
      const brevo = await safeGetConfig(args.restaurantId, 'BREVO_SMTP');
      if (brevo?.username && brevo?.password && brevo?.fromEmail) {
        return sendBrevoSmtp(brevo as any, args);
      }
      const smtp = await safeGetConfig(args.restaurantId, 'SMTP');
      if (smtp?.host && smtp?.username && smtp?.password) {
        // Checked again here: the host may have been saved before the rule, or its DNS changed since.
        try {
          return await sendSmtp({ ...(smtp as any), ...(await smtpTarget(smtp.host)) }, args);
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      }
    }
  }

  // 2. Env fallback (legacy paths + new India-friendly env routes)
  if (channel === 'SMS') {
    const provider = envProvider('NOTIFIER_SMS', 'SMS_PROVIDER');
    if (provider === '2factor' && process.env.TWOFACTOR_API_KEY) {
      if (!sms.ok && !isOtpSend(args)) return smsSkipped();
      return sendTwoFactor({
        apiKey: process.env.TWOFACTOR_API_KEY!,
        senderId: process.env.TWOFACTOR_SENDER_ID,
        templateName: process.env.TWOFACTOR_TEMPLATE_NAME,
        transactionalTemplateName: sms.ok ? sms.id : undefined
      }, args);
    }
    if (provider === 'msg91' && process.env.MSG91_AUTH_KEY) {
      if (!sms.ok) return smsSkipped();
      return sendMsg91({ authKey: process.env.MSG91_AUTH_KEY! }, { to: args.to, templateId: sms.id, vars: sms.vars });
    }
    if (provider === 'fast2sms' && process.env.FAST2SMS_API_KEY) {
      const dlt = process.env.FAST2SMS_ROUTE === 'dlt';
      if (dlt && !sms.ok && !isOtpSend(args)) return smsSkipped();
      return sendFast2Sms({
        apiKey: process.env.FAST2SMS_API_KEY!,
        senderId: process.env.FAST2SMS_SENDER_ID,
        route: process.env.FAST2SMS_ROUTE,
        messageId: dlt && sms.ok ? sms.id : process.env.FAST2SMS_MESSAGE_ID
      }, args);
    }
    if (provider === 'textlocal' && process.env.TEXTLOCAL_API_KEY) {
      return sendTextlocal({
        apiKey: process.env.TEXTLOCAL_API_KEY!,
        senderId: process.env.TEXTLOCAL_SENDER_ID!
      }, args);
    }
    if (provider === 'twilio' && process.env.TWILIO_ACCOUNT_SID) {
      return sendTwilioSms({ accountSid: process.env.TWILIO_ACCOUNT_SID!, authToken: process.env.TWILIO_AUTH_TOKEN!, fromNumber: process.env.TWILIO_FROM! }, args);
    }
  }
  if (channel === 'WHATSAPP') {
    const wa = envProvider('NOTIFIER_WHATSAPP');
    if ((wa === 'meta' || wa === 'meta_whatsapp' || wa === 'whatsapp_cloud') && process.env.META_WHATSAPP_ACCESS_TOKEN) {
      return sendMetaWhatsApp({
        phoneNumberId: process.env.META_WHATSAPP_PHONE_NUMBER_ID!,
        accessToken: process.env.META_WHATSAPP_ACCESS_TOKEN!,
        templateName: process.env.META_WHATSAPP_TEMPLATE_NAME,
        templateLang: process.env.META_WHATSAPP_TEMPLATE_LANG,
        apiVersion: process.env.META_WHATSAPP_API_VERSION,
        copyCodeButton: process.env.META_WHATSAPP_COPY_CODE_BUTTON,
      }, args);
    }
    // Named templates only. Login codes and plain text stay where they were: nothing is sent for them here.
    if (wa === 'msg91' && args.whatsappTemplate && process.env.MSG91_AUTH_KEY && process.env.MSG91_WHATSAPP_NUMBER) {
      return sendMsg91WhatsApp({ authKey: process.env.MSG91_AUTH_KEY, number: process.env.MSG91_WHATSAPP_NUMBER }, args.to, args.whatsappTemplate);
    }
    if (wa === 'twilio_whatsapp' && process.env.TWILIO_ACCOUNT_SID) {
      return sendTwilioWhatsApp({ accountSid: process.env.TWILIO_ACCOUNT_SID!, authToken: process.env.TWILIO_AUTH_TOKEN!, whatsappFrom: process.env.TWILIO_WHATSAPP_FROM! }, args);
    }
  }
  if (channel === 'EMAIL') {
    const provider = envProvider('NOTIFIER_EMAIL', 'EMAIL_PROVIDER');
    if (provider === 'zoho_smtp' && process.env.SMTP_USER) {
      return sendZohoSmtp({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT,
        username: process.env.SMTP_USER!,
        password: process.env.SMTP_PASS!,
        fromEmail: process.env.SMTP_FROM!,
        secure: process.env.SMTP_SECURE
      }, args);
    }
    if (provider === 'brevo_smtp' && process.env.SMTP_USER) {
      return sendBrevoSmtp({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT,
        username: process.env.SMTP_USER!,
        password: process.env.SMTP_PASS!,
        fromEmail: process.env.SMTP_FROM!,
        secure: process.env.SMTP_SECURE
      }, args);
    }
    if ((provider === 'smtp' || !provider) && process.env.SMTP_HOST) {
      return sendSmtp({
        host: process.env.SMTP_HOST!,
        port: process.env.SMTP_PORT || '587',
        username: process.env.SMTP_USER!,
        password: process.env.SMTP_PASS!,
        fromEmail: process.env.SMTP_FROM!,
        secure: process.env.SMTP_SECURE || 'false'
      }, args);
    }
  }

  // 3. Mock
  return sendMock(channel, args);
}

const SKIP_RECORD_WINDOW_MS = 24 * 60 * 60 * 1000;

async function alreadyRecordedAsSkipped(channel: Channel, args: SendArgs, error?: string): Promise<boolean> {
  try {
    const row = await prisma.notificationLog.findFirst({
      where: {
        channel, status: 'FAILED', to: args.to, template: args.template ?? null, error: error ?? null,
        // SMS bodies name one order each; repeating emails differ only in counts and times.
        ...(channel === 'EMAIL' ? {} : { body: redactForStorage(args) }),
        createdAt: { gte: new Date(Date.now() - SKIP_RECORD_WINDOW_MS) }
      },
      select: { id: true }
    });
    return !!row;
  } catch {
    return false; // when in doubt, record it
  }
}

async function dispatch(channel: Channel, args: SendArgs) {
  let result: SendResult;
  try {
    result = await sendOnChannel(channel, args);
  } catch (e) {
    // Provider misfires must never break the calling code path (order placement,
    // status transitions, etc). Journal the failure and return ok:false.
    log.error({ err: (e as Error).message, channel, to: args.to, template: args.template }, 'notify dispatcher threw');
    result = { ok: false, error: (e as Error).message };
  }
  recordNotifyOutcome(channel, result); // observability: live/mock + sent/failed per channel
  // An undeliverable message is recorded once a day, not once per attempt: with
  // no email provider, repeating alerts had piled up thousands of FAILED rows.
  if (result.skipped && (await alreadyRecordedAsSkipped(channel, args, result.error))) return result;
  // H6: never persist a live OTP code. The admin notifications view returns and
  // can substring-search `body`, so journaling the raw "Your verification code is
  // 123456" (and meta.otpCode) let a restaurant admin harvest live codes. Redact
  // the code out of both the stored body and meta for OTP-template sends. The
  // in-memory `args.body` used to actually deliver the SMS is untouched.
  const isOtp = isOtpSend(args);
  const storedBody = redactForStorage(args);
  let storedMeta: unknown = args.meta;
  if (isOtp && args.meta && typeof args.meta === 'object') {
    const { otpCode: _drop, ...rest } = args.meta as Record<string, unknown>;
    storedMeta = rest;
  }
  await prisma.notificationLog.create({
    data: {
      userId: args.userId ?? null,
      restaurantId: args.restaurantId ?? null,
      channel,
      to: args.to,
      subject: args.subject,
      body: storedBody,
      template: args.template,
      meta: storedMeta as any,
      status: result.ok ? 'SENT' : 'FAILED',
      error: result.error,
      sentAt: result.ok ? new Date() : null
    }
  }).catch((e) => log.error({ err: e }, 'failed to journal notification'));
  return result;
}

/** Can Flavrly's own sender deliver the phone order payment link now? Only with an approved template and a working provider. */
export function phoneOrderSenders(): { sms: boolean; whatsapp: boolean } {
  const env = (name: string) => !!process.env[name]?.trim();
  const sms = envProvider('NOTIFIER_SMS', 'SMS_PROVIDER');
  const wa = envProvider('NOTIFIER_WHATSAPP');
  return {
    sms: env('SMS_TEMPLATE_PHONE_ORDER_PAY') && ((sms === 'msg91' && env('MSG91_AUTH_KEY')) || (sms === '2factor' && env('TWOFACTOR_API_KEY')) || (sms === 'fast2sms' && env('FAST2SMS_API_KEY'))),
    whatsapp: env('WHATSAPP_TEMPLATE_PHONE_ORDER_PAY') && (
      (wa === 'msg91' && env('MSG91_AUTH_KEY') && env('MSG91_WHATSAPP_NUMBER'))
      || (['meta', 'meta_whatsapp', 'whatsapp_cloud'].includes(wa) && env('META_WHATSAPP_ACCESS_TOKEN') && env('META_WHATSAPP_PHONE_NUMBER_ID'))),
  };
}

export const notify = {
  sms:      (a: SendArgs) => dispatch('SMS', a),
  whatsapp: (a: SendArgs) => dispatch('WHATSAPP', a),
  email:    (a: SendArgs) => dispatch('EMAIL', a)
};
