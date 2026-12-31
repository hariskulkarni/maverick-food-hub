import { describe, it, expect } from 'vitest';
import { changedPrice, type PriceChange } from '@/lib/bulk-price';

describe('changedPrice', () => {
  it.each<[number, PriceChange, number]>([
    [100, { mode: 'set', value: 249 }, 249],
    [100, { mode: 'set', value: 10.005 }, 10.01],
    [0.1, { mode: 'add', value: 0.2 }, 0.3],
    [100, { mode: 'add', value: -20 }, 80],
    [10, { mode: 'add', value: -15 }, -5],
    [10.05, { mode: 'percent', value: 10 }, 11.06],
    [100, { mode: 'percent', value: 0.1 }, 100.1],
    [199, { mode: 'percent', value: -100 }, 0],
    [199, { mode: 'percent', value: 10, roundTo: 1 }, 219],
    [225, { mode: 'percent', value: 10, roundTo: 5 }, 250],
    [222, { mode: 'percent', value: 0, roundTo: 5 }, 220],
    [245, { mode: 'add', value: 0, roundTo: 10 }, 250],
    [10, { mode: 'add', value: -10.4, roundTo: 1 }, 0],
    [99_999_999.99, { mode: 'add', value: 0 }, 99_999_999.99],
  ])('%s with %j is %s', (price, change, expected) => {
    expect(changedPrice(price, change)).toBe(expected);
  });
});
