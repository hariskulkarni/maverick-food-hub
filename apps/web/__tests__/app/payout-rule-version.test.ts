import { expect, it } from 'vitest';
import { nextVersionName } from '@/app/platform/payouts/editor';
import { takeParam } from '@/lib/load-older';

it('a cloned pay rule gets the next version number of its name', () => {
  expect(nextVersionName('Standard', [])).toBe('Standard v2');
  expect(nextVersionName('Standard v3', ['Standard v3', 'Standard v4', 'Rain v9'])).toBe('Standard v5');
});

it('a list page loads at least one step and at most 5000 rows', () => {
  expect([undefined, 'x', '-5', '400', '999999'].map((v) => takeParam(v, 200))).toEqual([200, 200, 200, 400, 5000]);
});
