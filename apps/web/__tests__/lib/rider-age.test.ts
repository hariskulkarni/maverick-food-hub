import { expect, it } from 'vitest';
import { riderAgeProblem } from '@/lib/rider-age';

it('accepts a rider from the 18th birthday in India', () => {
  const before = new Date('2027-03-09T18:29:00Z');
  const birthday = new Date('2027-03-09T18:30:00Z');
  expect(riderAgeProblem('2009-03-10', before)).toMatch(/18/);
  expect(riderAgeProblem('2009-03-10', birthday)).toBeNull();
  expect(riderAgeProblem(new Date('2009-03-10'), birthday)).toBeNull();
  expect(riderAgeProblem('2008-02-29', new Date('2026-02-28T12:00:00Z'))).toMatch(/18/);
});

it('refuses a missing or impossible date', () => {
  for (const d of [null, undefined, '', '1990-02-30', '10/03/1990', '0190-03-10']) expect(riderAgeProblem(d)).toBe('Enter the date of birth.');
});
