import { describe, expect, it } from 'vitest';
import { realEmail, realPhone, withRealCount } from '@/lib/brand-sample';

describe('brand page', () => {
  it('never shows the contact details of the demo data', () => {
    expect([realEmail('hello@groupofcuisines.example'), realEmail('a@example.com'), realPhone('+91 99001 12233')]).toEqual([null, null, null]);
    expect([realEmail('hello@realgroup.in'), realEmail('a@contest.in'), realPhone('+91 98765 00001')]).toEqual(['hello@realgroup.in', 'a@contest.in', '+91 98765 00001']);
  });
  it('counts the restaurants that are there', () => {
    expect(withRealCount('Seven kitchens. One umbrella. Every craving.', 6)).toBe('Six kitchens. One umbrella. Every craving.');
    expect(withRealCount('A group running seven distinct restaurant concepts under one roof.', 14)).toBe('A group running 14 distinct restaurant concepts under one roof.');
    expect(withRealCount('Seven kitchens. One umbrella.', 1)).toBeNull();
    expect(withRealCount('Since 1998, good food.', 1)).toBe('Since 1998, good food.');
  });
});
