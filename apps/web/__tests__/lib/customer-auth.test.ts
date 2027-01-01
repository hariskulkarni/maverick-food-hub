import { describe, it, expect } from 'vitest';
import {
  toNationalDigits,
  toIndianE164,
  nationalFromE164,
  isValidIndianMobile,
  formatIndianMobile,
  codeInText,
  isCompleteOtp,
} from '@/lib/customer-auth';

describe('phone helpers', () => {
  it('reduces typed and pasted numbers to 10 national digits', () => {
    expect(toNationalDigits('98765 43210')).toBe('9876543210');
    expect(toNationalDigits('+91 98765-43210')).toBe('9876543210');
    expect(toNationalDigits('919876543210')).toBe('9876543210');
    expect(toNationalDigits('09876543210')).toBe('9876543210');
    expect(toNationalDigits('98765432109999')).toBe('9876543210');
    expect(toNationalDigits('')).toBe('');
  });

  it('produces the same +91 form the auth calls already expect', () => {
    expect(toIndianE164('9876500001')).toBe('+919876500001');
    expect(toIndianE164('+919876500001')).toBe('+919876500001');
    expect(toIndianE164('')).toBe('');
    // still passes the existing client-side check in the sign-in handlers
    expect(/^\+?\d{10,15}$/.test(toIndianE164('9876500001'))).toBe(true);
  });

  it('shows only the typed national digits for a partial +91 value (no stray 91)', () => {
    expect(nationalFromE164('+919')).toBe('9');
    expect(nationalFromE164('+91919')).toBe('919');
    expect(nationalFromE164('+919876543210')).toBe('9876543210');
    // Typing digit by digit through the field round-trips cleanly.
    let v = '';
    for (const ch of '9198765432') v = toIndianE164(nationalFromE164(v) + ch);
    expect(v).toBe('+919198765432');
  });

  it('validates Indian mobiles', () => {
    expect(isValidIndianMobile('9876543210')).toBe(true);
    expect(isValidIndianMobile('+919876543210')).toBe(true);
    expect(isValidIndianMobile('5876543210')).toBe(false);
    expect(isValidIndianMobile('98765')).toBe(false);
  });

  it('formats for display', () => {
    expect(formatIndianMobile('+919876543210')).toBe('+91 98765 43210');
    expect(formatIndianMobile('123')).toBe('123');
  });
});

describe('OTP helpers', () => {
  it('finds the code in a message or copied text, and only one of the right length', () => {
    expect(codeInText('622381')).toBe('622381');
    expect(codeInText('Code: 654-321')).toBe('654321');
    expect(codeInText('12 34', 4)).toBe('1234');
    expect(codeInText('Hello, 6223 is the code to log into your InfoT Portal account.', 4)).toBe('6223');
    expect(codeInText('Order 9876543210: 622381 is your code.\n\n@flavrly.in #622381')).toBe('622381');
    for (const bad of [null, undefined, '', 'no code', '12345', '1234567', '+91 98765 43210']) expect(codeInText(bad)).toBeNull();
  });

  it('knows when the code is complete', () => {
    expect(isCompleteOtp('123456')).toBe(true);
    expect(isCompleteOtp('12345')).toBe(false);
    expect(isCompleteOtp('12 456')).toBe(false);
  });

  it('follows a 4-digit length', () => {
    expect(isCompleteOtp('1234', 4)).toBe(true);
    expect(isCompleteOtp('123456', 4)).toBe(false);
  });
});
