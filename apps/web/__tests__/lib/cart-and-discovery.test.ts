import { describe, expect, it } from 'vitest';
import { isFromOtherBranch } from '@/app/(customer)/cart-context';
import { getDiscoveryCategory, itemMatchesCategory } from '@/lib/discovery-categories';
import { isDishAvailableNow, isComboOrderable } from '@/server/category-availability';

describe('cart of one restaurant', () => {
  it('notices a dish of another branch, and never asks for an empty cart or an unknown branch', () => {
    expect(isFromOtherBranch([{ branchId: 'a' }], 'b')).toBe(true);
    expect(isFromOtherBranch([{ branchId: 'a' }], 'a')).toBe(false);
    expect(isFromOtherBranch([], 'b')).toBe(false);
    expect(isFromOtherBranch([{ branchId: null }], 'b')).toBe(false);
    expect(isFromOtherBranch([{ branchId: 'a' }], null)).toBe(false);
  });
});

it('food categories match whole words and plurals only', () => {
  const is = (slug: string, name: string) => itemMatchesCategory(getDiscoveryCategory(slug)!, name, null);
  expect(is('beverages', 'Chocolate Brownie')).toBe(false); // "cola"
  expect(is('beverages', 'Pepper Steak')).toBe(false); // "tea"
  expect(is('beverages', 'Masala Tea')).toBe(true);
  expect(is('rolls', 'Egg Rolls')).toBe(true);
  expect(is('desserts', 'Blueberry Cheesecake')).toBe(true);
  expect(is('starters', 'Chicken 65')).toBe(true);
});

it('dish hours may run past midnight', () => {
  const rows = [5].map((dayOfWeek) => ({ dayOfWeek, startMin: 22 * 60, endMin: 2 * 60 })) as any; // Friday 22:00 to 02:00
  expect(isDishAvailableNow(rows, new Date('2026-12-04T23:00:00+05:30')).available).toBe(true); // Friday night
  expect(isDishAvailableNow(rows, new Date('2026-12-05T01:00:00+05:30')).available).toBe(true); // Saturday 01:00
  expect(isDishAvailableNow(rows, new Date('2026-12-05T03:00:00+05:30')).available).toBe(false);
  expect(isDishAvailableNow(rows, new Date('2026-12-04T01:00:00+05:30')).available).toBe(false);
});

it('a combo needs two dishes that are both on sale', () => {
  const on = { menuItem: { isAvailable: true } };
  expect(isComboOrderable({ isAvailable: true, items: [on, on] } as any)).toBe(true);
  expect(isComboOrderable({ isAvailable: true, items: [on] } as any)).toBe(false);
  expect(isComboOrderable({ isAvailable: true, items: [] } as any)).toBe(false);
  expect(isComboOrderable({ isAvailable: true, items: [on, { menuItem: { isAvailable: false } }] } as any)).toBe(false);
});
