import { expect, it } from 'vitest';
import { codeIn } from '../../../rider-native/lib/code-in';

it.each([
  ['Hello, 622381 is the code to log into your InfoT Portal account. -- Team CPaaS Info', '622381'],
  ['Your verification code is 123456. It expires in 5 minutes.', '123456'],
  ['123456 is your code.\n\n@flavrly.in #123456', '123456'],
  ['Call 9876543210 about your order', null],
  ['Rs 125000.50 debited from your account', null],
  ['6223 is your delivery code', null],
  [null, null],
])('text message: %s', (text, code) => expect(codeIn(text)).toBe(code));

it('copied text counts only when it is the code and nothing else', () => {
  expect(codeIn(' 622381\n', true)).toBe('622381');
  expect(codeIn('PIN 522002', true)).toBeNull();
});
