import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { commissionBase, commissionOn, DEFAULT_COMMISSION_PCT, DEFAULT_PAYMENT_FEE_PCT } from '@/lib/platform-fees';

it('the published default rates are the ones a new restaurant gets in the database', () => {
  const schema = readFileSync('prisma/schema.prisma', 'utf8');
  const dflt = (field: string) => Number(schema.match(new RegExp(`${field}\\s+Float\\s+@default\\(([\\d.]+)\\)`))?.[1]);
  expect(dflt('commissionPct')).toBe(DEFAULT_COMMISSION_PCT);
  expect(dflt('paymentFeePct')).toBe(DEFAULT_PAYMENT_FEE_PCT);
});

it('commission is on food after the restaurant discount and never negative', () => {
  expect(commissionOn(commissionBase(1000, 100), 15)).toBe(135);
  expect(commissionBase(100, 200)).toBe(0);
});
