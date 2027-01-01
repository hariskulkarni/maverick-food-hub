import { describe, expect, it } from 'vitest';
import { fromElsewhere, withLine, type CartLine } from '@/app/(customer)/cart-context';
import { MAX_PER_DISH, tooFarAhead } from '@/lib/checkout-helpers';

const line = (id: string, branchId: string | null = 'b1') => ({ id, refId: id, kind: 'item' as const, name: id, unitPrice: 10, branchId });

describe('cart lines', () => {
  it('a dish of another branch is noticed; old lines without a branch are not in the way', () => {
    const cart: CartLine[] = [{ ...line('a'), quantity: 1 }];
    expect(fromElsewhere(cart, 'b2')).toBe(true);
    expect(fromElsewhere(cart, 'b1')).toBe(false);
    expect(fromElsewhere(cart, null)).toBe(false);
    expect(fromElsewhere([{ ...line('a', null), quantity: 1 }], 'b2')).toBe(false);
  });
  it('the same line adds up, to the limit of the order API', () => {
    const cart = withLine(withLine([], line('a'), 2), line('b'), 1);
    expect(withLine(cart, line('a'), 3).map((l) => l.quantity)).toEqual([5, 1]);
    expect(withLine(cart, line('a'), 60)[0]!.quantity).toBe(MAX_PER_DISH);
    expect(withLine([], line('a'), 60)[0]!.quantity).toBe(MAX_PER_DISH);
  });
});

it('a slot more than seven days ahead is too far', () => {
  expect(tooFarAhead(new Date(7 * 86_400_000), 0)).toBe(false);
  expect(tooFarAhead(new Date(7 * 86_400_000 + 1), 0)).toBe(true);
});
