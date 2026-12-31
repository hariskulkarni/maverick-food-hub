import { describe, it, expect } from 'vitest';
import { isBeforeCooking, isCooking, prepChoice, prepMessage, timerText } from '@/lib/prep-time';

const now = Date.parse('2026-12-28T13:55:00Z'); // 7:25 pm in India
const inMin = (m: number) => new Date(now + m * 60_000).toISOString();
const msg = (extra: object = {}, at = now) => prepMessage({ status: 'ACCEPTED', fulfillmentType: 'DELIVERY', estimatedReadyAt: inMin(20), ...extra }, at);

describe('prepMessage', () => {
  it('shows the India clock time', () => {
    expect(msg()!.title).toMatch(/^Preparing your food\. Ready around 7:45\spm\.$/);
    expect(msg({}, now + 19.9 * 60_000)!.late).toBe(false);
  });
  it('the timer counts minutes and seconds, hours when needed, and stops at zero', () => {
    expect([25 * 60_000, 24 * 60_000 + 8_400, 59_000, 64 * 60_000 + 9_000, 0, -5_000].map(timerText)).toEqual(['25:00', '24:09', '0:59', '1:04:09', '0:00', '0:00']);
  });
  it('never shows zero, a minus or a time once late', () => {
    for (const late of [20, 21, 300]) {
      const m = msg({}, now + late * 60_000)!;
      expect(m.late).toBe(true);
      expect(`${m.title} ${m.detail} ${m.announce}`).not.toMatch(/\d/);
    }
  });
  it('says nothing before acceptance, when unpaid, once ready or closed, or without a time', () => {
    for (const status of ['PAYMENT_PENDING', 'PAYMENT_FAILED', 'RECEIVED', 'READY', 'RIDER_ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED_BY_RESTAURANT', 'REFUND_PENDING']) {
      expect(msg({ status })).toBeNull();
      expect(msg({ status, scheduledFor: inMin(500) })).toBeNull();
    }
    expect(msg({ estimatedReadyAt: null })).toBeNull();
  });
  it('a scheduled order shows no minutes until cooking starts', () => {
    expect(msg({ scheduledFor: inMin(300), estimatedReadyAt: null })!.announce).toBe('Your order is accepted. Cooking starts closer to your scheduled time.');
    expect(msg({ scheduledFor: inMin(300), status: 'PREPARING' })!.title).toContain('Ready around');
  });
  it('fits delivery, pickup and dine-in', () => {
    expect(msg()!.detail).toMatch(/Delivery/);
    expect(msg({ fulfillmentType: 'PICKUP' })!.detail).toMatch(/collect/);
    expect(msg({ fulfillmentType: 'DINE_IN' })!.detail).toMatch(/serve/);
  });
  it('is read out again only when the time changes', () => {
    expect(msg({}, now + 5 * 60_000)!.announce).toBe(msg()!.announce);
    expect(msg({ estimatedReadyAt: inMin(30) })!.announce).not.toBe(msg()!.announce);
  });
});

describe('when the kitchen chooses', () => {
  it('rounds a prediction up to a choice', () => {
    expect([0, 17.3, 20, 500].map(prepChoice)).toEqual([5, 20, 20, 120]);
  });
  it('on accept, or on start for a scheduled order', () => {
    const scheduledFor = inMin(300);
    expect([isBeforeCooking({ status: 'RECEIVED' }), isBeforeCooking({ status: 'ACCEPTED' })]).toEqual([true, false]);
    expect([isBeforeCooking({ status: 'RECEIVED', scheduledFor }), isBeforeCooking({ status: 'ACCEPTED', scheduledFor })]).toEqual([false, true]);
    expect([isCooking({ status: 'ACCEPTED' }), isCooking({ status: 'ACCEPTED', scheduledFor }), isCooking({ status: 'READY' })]).toEqual([true, false, false]);
  });
});
