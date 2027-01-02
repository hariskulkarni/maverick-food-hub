import { describe, expect, it } from 'vitest';
import * as app from '../../../kitchen-native/lib/orders';
import { CANCELLED_STATUSES, completionAction, hasRider, needsRider } from '@/lib/order-actions';
import { orderAge, parseKitchenSettings } from '@/lib/kitchen-settings';
import { isBeforeCooking, isCooking, PREP_CHOICES, PREP_MAX_MIN } from '@/lib/prep-time';

/** The kitchen app keeps its own copy of the board's rules: it must offer what the website offers, and nothing more. */
const STATUSES = ['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY', 'RIDER_ASSIGNED', 'PICKED_UP', 'DELIVERED', ...CANCELLED_STATUSES];
const ORDERS = STATUSES.flatMap((status) => [null, 'DELIVERY', 'PICKUP', 'DINE_IN'].flatMap((fulfillmentType) => [null, '2027-01-02T10:00:00Z'].flatMap((scheduledFor) =>
  [null, { status: 'PENDING' }, { status: 'ACCEPTED' }, { status: 'PICKED_UP' }, { status: 'REJECTED' }].map((assignment) => ({ status, fulfillmentType, scheduledFor, assignment })))));

describe('the kitchen app and the kitchen board of the website', () => {
  it('offer the same steps for every order', () => {
    for (const o of ORDERS) {
      expect(!!app.completionLabel(o), JSON.stringify(o)).toBe(!!completionAction(o));
      expect(app.needsRider(o)).toBe(needsRider(o));
      expect(app.hasRider(o)).toBe(hasRider(o));
      expect(app.isBeforeCooking(o)).toBe(isBeforeCooking(o));
      expect(app.isCooking(o)).toBe(isCooking(o));
    }
  });

  it('offer the same minutes', () => {
    expect([app.PREP_MIN, app.PREP_MAX]).toEqual([PREP_CHOICES[0], PREP_MAX_MIN]);
    expect(PREP_CHOICES.every((m) => m % app.PREP_STEP === 0)).toBe(true);
  });

  it('colour the age of an order the same way, with and without the restaurant’s own minutes', () => {
    const standard = parseKitchenSettings({}).screen;
    expect(standard).toMatchObject(app.STANDARD);
    for (const screen of [standard, { ...standard, ageColours: true }, { ...standard, ageColours: true, yellowMin: 3, redMin: 7 }])
      for (const status of STATUSES) for (let m = 0; m < 30; m++) expect(app.orderAge({ status }, m, screen)).toBe(orderAge({ status }, m, screen));
  });
});

it('puts every open order in exactly one column, and has words for every status', () => {
  const in_ = (status: string) => app.COLUMNS.filter((c) => (c.statuses as readonly string[]).includes(status)).map((c) => c.id);
  expect(['RECEIVED', 'ACCEPTED', 'PREPARING', 'READY'].map(in_)).toEqual([['new'], ['cooking'], ['cooking'], ['ready']]);
  expect(STATUSES.filter((s) => !app.STATUS[s])).toEqual([]);
  expect(CANCELLED_STATUSES.every(app.isCancelled)).toBe(true);
});

it('marks a note about an allergy', () => {
  for (const note of ['Nut allergy', 'I am ALLERGIC to prawns', 'gluten intolerant', 'నాకు పల్లీల అలెర్జీ', 'मुझे एलर्जी है']) expect(app.isAllergy(note), note).toBe(true);
  for (const note of ['No onion', 'Ring the bell']) expect(app.isAllergy(note), note).toBe(false);
});
