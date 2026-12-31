import { describe, expect, it } from 'vitest';
import { smsCode } from '@/hooks/use-sms-code';

describe('smsCode', () => {
  it('takes a code of the awaited length only', () => {
    expect(smsCode('1234', 4)).toBe('1234');
    expect(smsCode('12 34', 4)).toBe('1234');
    expect(smsCode('123456', 4, 8)).toBe('123456');
    for (const bad of [undefined, '', '123', '12345']) expect(smsCode(bad, 4)).toBeNull();
  });
});
