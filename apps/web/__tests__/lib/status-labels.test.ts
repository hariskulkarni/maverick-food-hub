import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@prisma/client';
import { STATUS_LABELS } from '@/lib/utils';

describe('STATUS_LABELS', () => {
  it('has a label for every order status', () => {
    expect(Object.values(OrderStatus).filter((s) => !STATUS_LABELS[s])).toEqual([]);
  });
});
