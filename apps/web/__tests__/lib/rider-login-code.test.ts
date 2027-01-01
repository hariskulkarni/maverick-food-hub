import { expect, it } from 'vitest';
import { codeIn } from '../../../rider-native/lib/code-in';

it.each([
  ['Hello, 6223 is the code to log into your InfoT Portal account. -- Team CPaaS Info', '6223'],
  ['Your verification code is 1234. It expires in 5 minutes.', '1234'],
  ['1234 is your code.\n\n@flavrly.in #1234', '1234'],
  ['Call 9876543210 about your order', null],
  ['Rs 1250.50 debited from your account', null],
  ['622381 is your bank code', null],
  [null, null],
])('text message: %s', (text, code) => expect(codeIn(text)).toBe(code));

it('copied text counts only when it is the code and nothing else', () => {
  expect(codeIn(' 6223\n', true)).toBe('6223');
  expect(codeIn('PIN 522002', true)).toBeNull();
});
