import { expect, it } from 'vitest';
import { optionIdsFromSummary } from '@/server/reorder';
import { inPreferredZone, onBreak } from '@/server/rider-preferences';

const options = [
  { id: 'a', name: 'Cheese' },
  { id: 'b', name: 'Cheese, extra' },
  { id: 'c', name: 'No onion' },
];

it('finds the option ids behind an order summary, or gives up', () => {
  expect(optionIdsFromSummary(null, options)).toEqual([]);
  expect(optionIdsFromSummary('Cheese, No onion', options)).toEqual(['a', 'c']);
  expect(optionIdsFromSummary('Cheese, extra, No onion', options)).toEqual(['b', 'c']);
  expect(optionIdsFromSummary('Olives', options)).toBeNull();
  expect(optionIdsFromSummary('Cheese', [...options, { id: 'd', name: 'Cheese' }])).toBeNull();
});

it('a break ends when its time is up', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  expect(onBreak(null, now)).toBe(false);
  expect(onBreak({ breakMode: true, breakUntil: null }, now)).toBe(true);
  expect(onBreak({ breakMode: true, breakUntil: new Date('2026-12-30T12:01:00Z') }, now)).toBe(true);
  expect(onBreak({ breakMode: true, breakUntil: now }, now)).toBe(false);
  expect(onBreak({ breakMode: false, breakUntil: null }, now)).toBe(false);
});

it('matches a typed zone anywhere in the address, ignoring empty ones', () => {
  expect(inPreferredZone(['kothrud '], ['12 Paud Road, Kothrud', null])).toBe(true);
  expect(inPreferredZone(['', ' '], ['Kothrud'])).toBe(false);
  expect(inPreferredZone(undefined, ['Kothrud'])).toBe(false);
});
