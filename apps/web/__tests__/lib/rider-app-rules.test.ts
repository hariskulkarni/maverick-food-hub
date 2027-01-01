/** Small rules of the rider app that touch money, dates and the state of a delivery. */
import { describe, expect, it } from 'vitest';
import { dayText, isoDay } from '../../../rider-native/lib/day-text';
import { docName } from '../../../rider-native/lib/doc-name';
import { TIERS } from '@/lib/rider-tiers';
import { amountText, rupees } from '../../../rider-native/lib/money';
import { orderHold } from '../../../rider-native/lib/order-hold';
import { pushTarget } from '../../../rider-native/lib/push-target';
import { sessionOver } from '../../../rider-native/lib/session-over';
import { Translator } from '../../../rider-native/lib/i18n/translate';
import te from '../../../rider-native/lib/i18n/te.json';

describe('money', () => {
  it('shows paise only when there are any, and never rounds them away', () => {
    expect(rupees('486.50')).toBe('₹486.50');
    expect(rupees(99.6)).toBe('₹99.60');
    expect(rupees('1520')).toBe('₹1,520');
    expect(rupees('40.00')).toBe('₹40');
    expect(rupees(Number.NaN)).toBe('₹0');
  });

  it('keeps the point of a typed or pasted amount', () => {
    expect(amountText('12.50')).toBe('12.50');
    expect(amountText('₹ 1,250.505')).toBe('1250.50');
    expect(amountText('12.')).toBe('12.');
    expect(amountText('1.2.3')).toBe('1.23');
  });
});

describe('day of expiry', () => {
  it('adds the dashes while typing and lets them go again', () => {
    expect(['3', '31', '310', '31032027'].map(dayText)).toEqual(['3', '31', '31-0', '31-03-2027']);
    expect(dayText('31-')).toBe('31');
  });

  it('sends the day the server expects and refuses days that do not exist', () => {
    expect(isoDay('31-03-2027')).toBe('2027-03-31');
    expect(isoDay('31-02-2027')).toBeNull();
    expect(isoDay('2027-03-31')).toBeNull();
    expect(isoDay('')).toBeNull();
  });
});

describe('order state', () => {
  const order = (status: string) => ({ status: 'PICKED_UP', order: { status } }) as Parameters<typeof orderHold>[0];
  it('knows a locked delivery code as its own state', () => {
    expect(orderHold(order('DELIVERY_OTP_FAILED'))).toBe('locked');
    expect(orderHold(order('CUSTOMER_UNREACHABLE'))).toBe('unreachable');
    expect(orderHold(order('CANCELLED_BY_ADMIN'))).toBe('closed');
    expect(orderHold(order('OUT_FOR_DELIVERY'))).toBeNull();
  });
});

describe('tapped push', () => {
  it('opens the screen for each kind the server sends, and nothing for others', () => {
    expect(pushTarget('order:new')).toBe('/pool');
    expect(pushTarget('assigned')).toBe('assigned');
    expect(pushTarget('message')).toBe('/messages');
    expect(pushTarget('ticket')).toBe('/support');
    expect(pushTarget('batch:invitation')).toBeNull();
    expect(pushTarget(undefined)).toBeNull();
  });
});

describe('session', () => {
  it('is over on 401 and on the bare Forbidden, not on other refusals', () => {
    expect(sessionOver(401, { error: 'session_expired' })).toBe(true);
    expect(sessionOver(403, 'Forbidden')).toBe(true);
    expect(sessionOver(403, 'Rider not approved')).toBe(false);
    expect(sessionOver(403, { error: 'test_account' })).toBe(false);
    expect(sessionOver(500, 'Forbidden')).toBe(false);
  });
});

describe('answers of the server in Telugu', () => {
  const telugu = new Translator(te);
  it.each([
    'That code is incorrect. Ask the customer to read it again (3 tries left).',
    'Too many incorrect codes. Contact Flavrly support to complete this delivery.',
    'You already have 2 active deliveries (limit 2). Finish one first.',
    'Cash limit reached: ₹2000 of cash orders already held (limit ₹2000). Deposit the cash first, or take a prepaid order.',
    'Enter a valid UPI ID like name@bank.',
    'You can withdraw up to ₹99.60 right now.',
    'Driving licence format invalid (expected e.g. MH1420110012345).',
    'Your session has ended. Please sign in again.',
  ])('%s', (text) => {
    expect(telugu.text(text)).toMatch(/[\u0c00-\u0c7f]/);
  });
});

it('every document name on the profile has a Telugu text', () => {
  expect(te).toHaveProperty('Customer'); // the route card: "3 min to customer"
  for (const t of ['AADHAAR', 'DRIVING_LICENSE', 'VEHICLE_RC', 'VEHICLE_INSURANCE', 'PAN_CARD']) expect(te).toHaveProperty(docName(t));
});

it('the rider levels, which come from the server, have Telugu texts in the app', () => {
  for (const text of TIERS.flatMap((t) => [t.requirement, ...t.perks])) expect(Object.keys(te)).toContain(text);
});
