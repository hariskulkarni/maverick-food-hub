/**
 * Every SMS Flavrly can send, with the exact text to register for DLT and the
 * env variable that holds the provider's id for the approved template.
 *
 * India only delivers SMS whose text matches a registered template, so each
 * message needs its own id. A message whose id is not set, or whose text no
 * longer matches the text below, is not sent (see notifications.ts).
 *
 * ##VAR1##, ##VAR2##… are the variables. Their values are read back out of the
 * finished message, so callers keep passing a plain `body`.
 *
 * docs/SMS-DLT-TEMPLATES.md is the owner's copy; a test keeps the two in step.
 */
import { brand } from '@/lib/brand';

export interface SmsTemplate {
  /** `template` value(s) passed to notify.sms(). A trailing `*` matches a prefix. */
  template: string;
  env: string;
  text: string;
  when: string;
}

const B = brand.name;

/** Order matters: exact templates come before the `order.*` catch-all. */
export const SMS_TEMPLATES: SmsTemplate[] = [
  { template: 'otp.login', env: 'SMS_TEMPLATE_OTP_LOGIN', when: 'Login code, only when the MSG91 OTP service itself fails',
    text: 'Your verification code is ##VAR1##. It expires in 5 minutes.' },
  { template: 'delivery.otp', env: 'SMS_TEMPLATE_DELIVERY_OTP', when: 'Order leaves for delivery',
    text: `Your delivery code is ##VAR1##. Share only with your ${B} rider. Order ##VAR2##.` },
  { template: 'order.placed', env: 'SMS_TEMPLATE_ORDER_PLACED', when: 'Order placed',
    text: `${B}: Order ##VAR1## received. We'll start cooking once accepted.` },
  { template: 'order.placed', env: 'SMS_TEMPLATE_ORDER_AWAITING_PAYMENT', when: 'Order placed, bank payment still being checked',
    text: `${B}: Order ##VAR1## is awaiting payment verification. Please do not pay again while confirmation is pending.` },
  { template: 'order.feedback_request', env: 'SMS_TEMPLATE_ORDER_FEEDBACK', when: 'After delivery',
    text: `${B}: How was order ##VAR1##? Leave quick feedback: ##VAR2##` },
  { template: 'order.*', env: 'SMS_TEMPLATE_ORDER_STATUS', when: 'Every other order status change',
    text: `${B}: Order ##VAR1## - ##VAR2##.` },
  { template: 'phone-order.pay', env: 'SMS_TEMPLATE_PHONE_ORDER_PAY', when: 'To a caller, link to pay for a phone order',
    text: '##VAR1##: your order ##VAR2## is ready to pay, Rs ##VAR3##. Pay by ##VAR4##: ##VAR5## We never ask for your PIN or OTP.' },
  { template: 'staff.order_unaccepted', env: 'SMS_TEMPLATE_STAFF_ORDER_UNACCEPTED', when: 'To the restaurant, order still not accepted',
    text: `${B}: Order ##VAR1## at ##VAR2## is still waiting. Please accept or reject it in your orders screen now.` },
  { template: 'restaurant.approved', env: 'SMS_TEMPLATE_RESTAURANT_APPROVED', when: 'To the owner, application approved',
    text: `${B}: ##VAR1## is approved. Sign in to finish setup: ##VAR2##` },
  { template: 'restaurant.rejected', env: 'SMS_TEMPLATE_RESTAURANT_REJECTED', when: 'To the owner, application not approved',
    text: `${B}: Your application for ##VAR1## was not approved. Sign in to see the reason: ##VAR2##` },
  { template: 'rider.approved', env: 'SMS_TEMPLATE_RIDER_APPROVED_PLATFORM', when: 'Rider approved by the platform',
    text: `${B}: You're approved to ride on the platform. Sign in at ##VAR1## and toggle ONLINE to start claiming orders.` },
  { template: 'rider.approved', env: 'SMS_TEMPLATE_RIDER_APPROVED_RESTAURANT', when: 'Rider approved by a restaurant',
    text: `${B}: You're approved to ride for ##VAR1##. Sign in at ##VAR2##` },
  { template: 'rider.kyc.expired', env: 'SMS_TEMPLATE_RIDER_KYC_EXPIRED', when: 'Rider document expired',
    text: `${B}: your ##VAR1## has expired. Upload the renewed document in the rider app (Profile → KYC documents) to keep receiving orders.` },
  { template: 'rider.kyc.expiring', env: 'SMS_TEMPLATE_RIDER_KYC_EXPIRING', when: 'Rider document about to expire',
    text: `${B}: your ##VAR1## expires in ##VAR2##. Upload the renewed document in the rider app to avoid going offline.` },
  { template: 'rider.sos.emergency_contact', env: 'SMS_TEMPLATE_RIDER_SOS_CONTACT', when: 'Rider pressed SOS, to their emergency contacts',
    text: `${B} SOS: ##VAR1## triggered an emergency alert at ##VAR2## IST. Location: ##VAR3## Please call them now; dial 112 if needed.` },
  { template: 'rider.sos.emergency_contact', env: 'SMS_TEMPLATE_RIDER_SOS_CONTACT_NO_LOCATION', when: 'Same, when the rider\'s location is unknown',
    text: `${B} SOS: ##VAR1## triggered an emergency alert at ##VAR2## IST. Location not available. Please call them now; dial 112 if needed.` },
  { template: 'alert.license.expiry', env: 'SMS_TEMPLATE_FSSAI_EXPIRY', when: 'To the restaurant, FSSAI licence expiring or expired',
    text: '##VAR1##: FSSAI licence for ##VAR2## ##VAR3## (##VAR4##). ##VAR5## & re-upload in Admin > Settings.' },
  { template: 'alert.review.recovery', env: 'SMS_TEMPLATE_LOW_RATING', when: 'To the restaurant, low rating received',
    text: '##VAR1##: ##VAR2## was rated ##VAR3##/5. ##VAR4## open service-recovery ticket(s): ##VAR5##' },
  { template: 'reviews.negative_alert', env: 'SMS_TEMPLATE_REVIEW_NEGATIVE_ONE', when: 'To the restaurant, one low Google review',
    text: '##VAR1##: new ##VAR2##* Google review. Reply: ##VAR3##' },
  { template: 'reviews.negative_alert', env: 'SMS_TEMPLATE_REVIEW_NEGATIVE_MANY', when: 'To the restaurant, several low Google reviews',
    text: '##VAR1##: ##VAR2## new low-rated Google reviews. Reply: ##VAR3##' },
  { template: 'reviews.sla_escalation', env: 'SMS_TEMPLATE_REVIEW_OVERDUE', when: 'To the restaurant, Google review replies overdue',
    text: '##VAR1##: ##VAR2## Google review ##VAR3## overdue (> ##VAR4##h). ##VAR5##' },
  { template: 'reviews.weekly_digest', env: 'SMS_TEMPLATE_REVIEW_DIGEST', when: 'To the restaurant, weekly review summary',
    text: '##VAR1## weekly Google: ##VAR2## reviews, avg ##VAR3##, reply rate ##VAR4##%, ##VAR5## overdue. ##VAR6##' },
  { template: 'review.request', env: 'SMS_TEMPLATE_REVIEW_REQUEST', when: 'To the customer, review request',
    text: 'How was your ##VAR1## order ##VAR2##? Rate it: ##VAR3## . Stop review requests: ##VAR4##' },
  { template: 'review.request.reminder', env: 'SMS_TEMPLATE_REVIEW_REMINDER', when: 'To the customer, review reminder',
    text: 'Quick reminder: how was your ##VAR1## order ##VAR2##? Rate it: ##VAR3## . Stop review requests: ##VAR4##' },
  { template: 'alert.obs', env: 'SMS_TEMPLATE_PLATFORM_ALERT', when: 'To platform admins, system alert',
    text: 'Flavrly ##VAR1##: ##VAR2##' },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Long dashes are registered as "-" so the message stays plain-text SMS. */
const plain = (s: string) => s.replace(/[\u2013\u2014]/g, '-');

/** VAR1…VARn read out of `body`, or null when the body is not this template's text. */
export function matchSmsTemplate(text: string, body: string): Record<string, string> | null {
  const parts = plain(text).split(/##VAR\d+##/).map(escapeRe);
  const m = plain(body).match(new RegExp(`^${parts.join('(.+?)')}$`, 's'));
  return m ? Object.fromEntries(m.slice(1).map((v, i) => [`VAR${i + 1}`, v])) : null;
}

export type ResolvedSms = { ok: true; id: string; vars: Record<string, string> } | { ok: false; error: string };

export function resolveSmsTemplate(template: string | undefined, body: string): ResolvedSms {
  const t = template ?? '';
  for (const e of SMS_TEMPLATES) {
    if (e.template.endsWith('*') ? !t.startsWith(e.template.slice(0, -1)) : e.template !== t) continue;
    const vars = matchSmsTemplate(e.text, body);
    if (!vars) continue;
    const id = process.env[e.env]?.trim();
    return id ? { ok: true, id, vars } : { ok: false, error: `Not sent: no approved SMS template id for "${t}" (set ${e.env})` };
  }
  return { ok: false, error: `Not sent: the text of "${t || 'untitled'}" matches no registered SMS template` };
}
