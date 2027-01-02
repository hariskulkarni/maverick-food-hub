import { expect, it } from 'vitest';
import { codeIn, nationalDigits, sendCodeError } from '../../../rider-native/lib/code-in';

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

it.each([
  ['98765 43210', '9876543210'],
  ['+91 98765 43210', '9876543210'],
  ['09876543210', '9876543210'],
  ['9198765432', '9198765432'],
])('number typed or pasted: %s', (typed, digits) => expect(nationalDigits(typed)).toBe(digits));

it('says what went wrong when no code could be asked for', () => {
  expect(sendCodeError(0, 'x')).toMatch(/^No answer from Flavrly/);
  expect(sendCodeError(502, 'x')).toMatch(/fault on our side/);
  expect(sendCodeError(429, 'Please wait 31s before requesting another code.')).toBe('Please wait 31s before requesting another code.');
  expect(sendCodeError(429, 'rate_limited')).toMatch(/^Too many attempts/);
});
