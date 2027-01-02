/** The rider phone app has no test runner of its own, so its phone-free alarm rules are tested here. */
import { describe, expect, it } from 'vitest';
import { alarmProblems, delivering, foodReadyNow, freshInPool, waiting } from '../../../rider-native/lib/order-watch-core';

const job = (id: string, status: string, food = 'PREPARING') => ({ id, orderId: `o-${id}`, status, order: { code: `C-${id}`, status: food } });
const pool = (...ids: string[]) => ids.map((orderId) => ({ orderId }));

describe('rider app: order alarm', () => {
  it('rings only for orders that wait for an answer', () => {
    expect(waiting([job('1', 'PENDING'), job('2', 'ACCEPTED'), job('3', 'PICKED_UP')])).toEqual([{ id: '1', code: 'C-1', orderId: 'o-1' }]);
  });

  it('is on a delivery only after accepting', () => {
    expect(delivering([job('1', 'PENDING')])).toBe(false);
    expect(delivering([job('1', 'PENDING'), job('2', 'PICKED_UP')])).toBe(true);
  });

  it('says once that the food of an accepted order is ready, and not on the first look', () => {
    const first = foodReadyNow(null, [job('1', 'ACCEPTED'), job('2', 'ACCEPTED', 'READY')]);
    expect(first.ready).toEqual([]);
    const second = foodReadyNow(first.known, [job('1', 'ACCEPTED', 'READY'), job('2', 'ACCEPTED', 'READY')]);
    expect(second.ready.map((a) => a.id)).toEqual(['1']);
    expect(foodReadyNow(second.known, [job('1', 'ACCEPTED', 'READY')]).ready).toEqual([]);
    expect(foodReadyNow({ '3': 'PREPARING' }, [job('3', 'PENDING', 'READY')]).ready).toEqual([]);
  });

  it('learns the pool on the first look and then reports each order once', () => {
    const first = freshInPool(null, pool('a', 'b'));
    expect(first).toEqual({ fresh: [], known: ['a', 'b'] });
    const second = freshInPool(first.known, pool('b', 'c'));
    expect(second.fresh).toEqual(pool('c'));
    expect(freshInPool(second.known, pool('a', 'c')).fresh).toEqual([]);
  });

  it('reports the first order after an empty pool, and does not grow for ever', () => {
    expect(freshInPool([], pool('a')).fresh).toEqual(pool('a'));
    const many = freshInPool([], pool(...Array.from({ length: 250 }, (_, i) => `${i}`))).known;
    expect(many).toHaveLength(200);
    expect(many.at(-1)).toBe('249');
  });

  it('names what keeps the alarm from being heard', () => {
    const good = { notifications: true, channel: true, fullScreen: true, battery: true, disturb: false, volume: 1 } as const;
    expect(alarmProblems(good)).toEqual([]);
    expect(alarmProblems({ ...good, volume: 0.2, disturb: true, channel: false, fullScreen: false })).toEqual(['channel', 'volume', 'fullScreen', 'disturb']);
  });
});
