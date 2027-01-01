import { expect, it } from 'vitest';
import { isNewCode } from '@/hooks/use-copied-code';

const at = (text: string, seen?: string, entered = '') => isNewCode(text, { seen, entered, length: 4 });

it('takes a code copied while the screen is open', () => {
  expect(at('6223', 'shopping list')).toBe(true);
  expect(at('6223', '')).toBe(true);
  expect(at('6223', undefined, '1111')).toBe(true); // after a wrong code was pasted
});

it('leaves everything else alone', () => {
  expect(at('6223')).toBe(false); // copied before the screen opened
  expect(at('6223', '6223')).toBe(false); // already tried
  expect(at('6223', undefined, '6223')).toBe(false);
  for (const other of ['622', '62231', 'my pin is 6223', '']) expect(at(other, 'x')).toBe(false);
});
