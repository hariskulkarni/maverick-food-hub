import { describe, expect, it } from 'vitest';
import { payLink, phoneOrderMessage, phoneOrderMessageVars, phoneOrderStage, smsUrl, staffCustomerName, whatsappUrl } from '@/lib/phone-order';
import { phoneOrderToken, phoneTokenHash } from '@/server/phone-order-rules';
import { SMS_TEMPLATES } from '@/server/notifications/sms-templates';
import { redactText } from '@/server/observability/redact';

const now = new Date('2031-01-01T10:00:00Z');
const at = (min: number) => new Date(now.getTime() + min * 60_000);
const base = { closedReason: null, orderStatus: 'PAYMENT_PENDING', paidAt: null, paying: false, openedAt: null, sendCount: 0, expiresAt: at(20) } as const;

describe('stage', () => {
  it.each([
    ['NOT_SENT', {}],
    ['SENT', { sendCount: 1 }],
    ['OPENED', { sendCount: 1, openedAt: now }],
    ['PAYING', { openedAt: now, paying: true }],
    ['PAID', { orderStatus: 'PREPARING', paidAt: now, expiresAt: at(-30) }],
    ['EXPIRED', { sendCount: 1, expiresAt: at(-1) }],
    ['EXPIRED', { closedReason: 'EXPIRED', orderStatus: 'CANCELLED_BY_ADMIN' }],
    ['CANCELLED', { closedReason: 'CANCELLED', orderStatus: 'CANCELLED_BY_ADMIN' }],
    ['NOT_MINE', { closedReason: 'NOT_MINE', orderStatus: 'CANCELLED_BY_CUSTOMER' }],
  ])('%s', (stage, over) => {
    expect(phoneOrderStage({ ...base, ...over } as Parameters<typeof phoneOrderStage>[0], now)).toBe(stage);
  });
});

describe('the message', () => {
  const vars = { restaurantName: 'Spice Hut', code: 'AB12', total: 450, expiresAt: at(20), link: payLink('T'.repeat(32)) };
  const message = phoneOrderMessage(vars);

  it('is word for word the registered SMS template', () => {
    const { text } = SMS_TEMPLATES.find((t) => t.template === 'phone-order.pay')!;
    expect(phoneOrderMessageVars(vars).reduce((s, v, i) => s.replace(`##VAR${i + 1}##`, v), text)).toBe(message);
  });
  it('goes into both links whole', () => {
    expect(new URL(whatsappUrl('+919800000001', message)).searchParams.get('text')).toBe(message);
    expect(decodeURIComponent(smsUrl('+919800000001', message).split('body=')[1]!)).toBe(message);
  });
  it('the secret of the link never reaches a log', () => {
    expect(redactText(message)).not.toContain('T'.repeat(32));
    expect(redactText(`GET /pay?t=${'a'.repeat(32)}`)).not.toContain('a'.repeat(32));
  });
});

it('the secret needs the server key: another key gives another link', () => {
  const before = process.env.NEXTAUTH_SECRET;
  process.env.NEXTAUTH_SECRET = 'one';
  const one = phoneOrderToken('id');
  expect(phoneOrderToken('id')).toBe(one);
  process.env.NEXTAUTH_SECRET = 'two';
  expect(phoneOrderToken('id')).not.toBe(one);
  expect(phoneTokenHash(one)).toMatch(/^[0-9a-f]{64}$/);
  if (before === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = before;
});

it('staff see the name given on the call, never the account name behind the number', () => {
  const customer = { name: 'Account Name' };
  expect(staffCustomerName({ source: 'PHONE', phoneOrder: { callerName: 'Asha' }, customer })).toBe('Asha');
  expect(staffCustomerName({ source: 'PHONE', phoneOrder: null, customer })).not.toBe('Account Name');
  expect(staffCustomerName({ source: 'ONLINE', phoneOrder: null, customer })).toBe('Account Name');
});
