/**
 * AES-256-GCM helpers for integration secrets.
 *
 * Key resolution:
 *   - PRODUCTION: INTEGRATION_ENCRYPTION_KEY (32 bytes, base64) is REQUIRED.
 *     There is intentionally NO fallback in production — deriving a key from
 *     NEXTAUTH_SECRET would couple secret-at-rest encryption to the session
 *     secret (rotating one silently breaks the other) and is weaker than a
 *     dedicated random key. Missing/invalid key → hard fail at first use.
 *   - DEV/TEST only: if INTEGRATION_ENCRYPTION_KEY is absent we derive a
 *     deterministic key from NEXTAUTH_SECRET so local dev/CI boots without
 *     extra setup. This path is unreachable in production.
 *
 * Ciphertext format: base64( iv(12) ‖ authTag(16) ‖ ciphertext )
 *   Once a previous key is set, new values are written as k<keyId>:<the same>,
 *   where keyId is the start of the key's SHA-256. A value without it was
 *   written before any key change and is tried with every key.
 *
 * Changing the key: put the old one in INTEGRATION_ENCRYPTION_KEY_PREVIOUS
 * (comma separated when there are several), set the new
 * INTEGRATION_ENCRYPTION_KEY and restart. Old values still open and move to the
 * new key when they are next saved. Remove an old key only when no value needs
 * it; until then keep both safe. Older app versions cannot read k<keyId> values.
 *
 * Generate a production key with:  openssl rand -base64 32
 */

import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'crypto';

const IS_PROD = process.env.NODE_ENV === 'production';

function parseKey(raw: string, name: string): Buffer {
  const buf = Buffer.from(raw, 'base64');
  if (buf.length !== 32) {
    throw new Error(`${name} must decode to exactly 32 bytes (got ${buf.length}). Generate one with: openssl rand -base64 32`);
  }
  return buf;
}

function previousKeys(): Buffer[] {
  return (process.env.INTEGRATION_ENCRYPTION_KEY_PREVIOUS ?? '')
    .split(',').map((k) => k.trim()).filter(Boolean)
    .map((k) => parseKey(k, 'INTEGRATION_ENCRYPTION_KEY_PREVIOUS'));
}

const keyId = (key: Buffer) => createHash('sha256').update(key).digest('hex').slice(0, 8);

function resolveKey(): Buffer {
  const raw = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (raw) return parseKey(raw, 'INTEGRATION_ENCRYPTION_KEY');

  // No dedicated key set.
  if (IS_PROD) {
    // Hard fail — never silently fall back to NEXTAUTH_SECRET in production.
    throw new Error(
      'INTEGRATION_ENCRYPTION_KEY is required in production and is missing. ' +
        'Set a 32-byte base64 key (openssl rand -base64 32) in the environment. ' +
        'Refusing to derive an encryption key from NEXTAUTH_SECRET in production.'
    );
  }

  const seed = process.env.NEXTAUTH_SECRET;
  if (!seed) {
    throw new Error(
      'No encryption key available. Set INTEGRATION_ENCRYPTION_KEY (32-byte base64) or NEXTAUTH_SECRET (dev only).'
    );
  }
  // Deterministic DEV-ONLY key derived from NEXTAUTH_SECRET. Unreachable in prod.
  return createHash('sha256').update(`integration-v1:${seed}`).digest();
}

export function encryptJSON(plain: unknown): string {
  const key = resolveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.from(JSON.stringify(plain), 'utf8');
  const enc = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = Buffer.concat([iv, tag, enc]).toString('base64');
  // Tagged only after a key change, so the previous release can still read everything until then.
  return previousKeys().length ? `k${keyId(key)}:${blob}` : blob;
}

export function decryptJSON<T = unknown>(blob: string): T {
  const [, id, body] = /^k([0-9a-f]{8}):(.*)$/s.exec(blob) ?? [null, null, blob];
  const keys = [resolveKey(), ...previousKeys()].filter((k) => !id || keyId(k) === id);
  if (!keys.length) throw new Error(`No encryption key with id ${id} is configured. Add it to INTEGRATION_ENCRYPTION_KEY_PREVIOUS.`);
  const buf = Buffer.from(body!, 'base64');
  if (buf.length < 12 + 16 + 1) throw new Error('ciphertext too short');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  let failure: unknown;
  for (const key of keys) {
    let dec: Buffer;
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      dec = Buffer.concat([decipher.update(ct), decipher.final()]);
    } catch (e) {
      failure = e; // wrong key or changed data: GCM cannot tell which, so try the next key
      continue;
    }
    return JSON.parse(dec.toString('utf8')) as T;
  }
  throw failure;
}

const FIELD_PREFIX = 'enc:v1:';

/** For a text column that already holds clear values: new values are encrypted, old ones stay readable. */
export function encryptField(plain: string): string {
  return FIELD_PREFIX + encryptJSON(plain);
}

export function decryptField(stored: string | null): string | null {
  return stored?.startsWith(FIELD_PREFIX) ? decryptJSON<string>(stored.slice(FIELD_PREFIX.length)) : stored;
}

/** Mask: show last `tail` chars (default 4) and replace the rest with bullets. */
export function maskSecret(s: string | undefined | null, tail = 4): string {
  if (!s) return '';
  if (s.length <= tail) return '•'.repeat(s.length);
  return '•'.repeat(Math.max(4, s.length - tail)) + s.slice(-tail);
}
