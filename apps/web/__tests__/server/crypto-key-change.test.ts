/** Changing INTEGRATION_ENCRYPTION_KEY: old values still open, new ones say which key they need. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptField, decryptJSON, encryptField, encryptJSON } from '@/server/crypto';

const [A, B, C] = [1, 2, 3].map(() => randomBytes(32).toString('base64'));
const keys = (current: string, previous = '') => {
  vi.stubEnv('INTEGRATION_ENCRYPTION_KEY', current);
  vi.stubEnv('INTEGRATION_ENCRYPTION_KEY_PREVIOUS', previous);
};
beforeEach(() => keys(A));
afterEach(() => vi.unstubAllEnvs());

it('writes the old format until a key is changed, so the previous release can read it', () => {
  expect(encryptJSON({ a: 1 })).toMatch(/^[A-Za-z0-9+/=]+$/);
});

it('opens values from every configured key', () => {
  const first = encryptJSON({ v: 'first' });
  const field = encryptField('field');
  keys(B, A);
  const second = encryptJSON({ v: 'second' });
  expect(second).toMatch(/^k[0-9a-f]{8}:/);
  expect(decryptJSON(first)).toEqual({ v: 'first' });
  expect(decryptField(field)).toBe('field');
  keys(C, `${B}, ${A}`);
  expect(decryptJSON(first)).toEqual({ v: 'first' });
  expect(decryptJSON(second)).toEqual({ v: 'second' });
  expect(decryptField(encryptField('new'))).toBe('new');
});

it('fails clearly when the key is missing, changed data or a bad previous key', () => {
  const plain = encryptJSON(1);
  keys(B, A);
  const tagged = encryptJSON(1);
  keys(C);
  expect(() => decryptJSON(plain)).toThrow();
  expect(() => decryptJSON(tagged)).toThrow(/No encryption key with id/);
  keys(B, A);
  expect(() => decryptJSON(tagged.slice(0, -6) + (tagged.at(-6) === 'A' ? 'B' : 'A') + tagged.slice(-5))).toThrow();
  keys(B, 'short');
  expect(() => encryptJSON(1)).toThrow(/INTEGRATION_ENCRYPTION_KEY_PREVIOUS must decode/);
});
