/**
 * Play Integrity verdict handling. The Google client is injected (never a real
 * network call or credentials): we assert the label→verdict mapping and the
 * degrade paths (not configured, decode error).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { issueIntegrityNonce, mapVerdict, verifyIntegrityToken, type DecodeClient } from '@/server/rider-integrity/play-integrity';

const APP = 'com.example.rider';
const client = (labels: string[], request: { requestPackageName?: string; nonce?: string } = {}): DecodeClient => ({
  async decode() {
    return { deviceRecognitionVerdict: labels, requestPackageName: APP, nonce: await issueIntegrityNonce('r1'), ...request };
  },
});
const throwingClient: DecodeClient = {
  async decode() {
    throw new Error('400 from Google');
  },
};

describe('mapVerdict', () => {
  it('device / strong integrity passes', () => {
    expect(mapVerdict(['MEETS_DEVICE_INTEGRITY', 'MEETS_BASIC_INTEGRITY'])).toBe('MEETS_DEVICE_INTEGRITY');
    expect(mapVerdict(['MEETS_STRONG_INTEGRITY'])).toBe('MEETS_DEVICE_INTEGRITY');
  });
  it('basic-only is a weaker pass', () => {
    expect(mapVerdict(['MEETS_BASIC_INTEGRITY'])).toBe('MEETS_BASIC_INTEGRITY');
  });
  it('empty or emulator-only fails', () => {
    expect(mapVerdict([])).toBe('FAILED');
    expect(mapVerdict(['MEETS_VIRTUAL_INTEGRITY'])).toBe('FAILED');
  });
});

describe('verifyIntegrityToken (injected client)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXTAUTH_SECRET', 'test-only');
    vi.stubEnv('PLAY_INTEGRITY_PACKAGE_NAME', APP);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  const good = ['MEETS_DEVICE_INTEGRITY'];
  it('a token made by another app fails', async () => {
    expect(await verifyIntegrityToken('tok', 'r1', client(good, { requestPackageName: 'com.other' }))).toMatchObject({ verdict: 'FAILED', detail: 'wrong_app' });
  });
  it('a nonce that is missing, made up or another rider\'s proves nothing', async () => {
    for (const nonce of [undefined, '', 'bm9uY2U', await issueIntegrityNonce('r2')]) {
      expect(await verifyIntegrityToken('tok', 'r1', client(good, { nonce }))).toMatchObject({ verdict: 'UNEVALUATED', detail: 'bad_nonce' });
    }
  });
  it('a nonce older than five minutes proves nothing', async () => {
    const nonce = await issueIntegrityNonce('r1');
    vi.useFakeTimers({ now: Date.now() + 301_000 });
    expect((await verifyIntegrityToken('tok', 'r1', client(good, { nonce }))).detail).toBe('bad_nonce');
  });
  it('the nonce fits what Google accepts', async () => {
    expect(await issueIntegrityNonce('c'.repeat(30))).toMatch(/^[A-Za-z0-9_-]{16,500}$/);
  });
  it('maps a genuine device to a pass verdict', async () => {
    const r = await verifyIntegrityToken('tok', 'r1', client(['MEETS_DEVICE_INTEGRITY']));
    expect(r).toMatchObject({ configured: true, verdict: 'MEETS_DEVICE_INTEGRITY' });
  });
  it('maps an empty verdict to FAILED', async () => {
    const r = await verifyIntegrityToken('tok', 'r1', client([]));
    expect(r.verdict).toBe('FAILED');
    expect(r.detail).toBe('no_device_verdict');
  });
  it('a decode error degrades to UNEVALUATED (never punishes)', async () => {
    const r = await verifyIntegrityToken('tok', 'r1', throwingClient);
    expect(r).toMatchObject({ configured: true, verdict: 'UNEVALUATED', detail: 'decode_error' });
  });
  it('not configured (no client, no env) → configured:false / UNEVALUATED', async () => {
    vi.stubEnv('PLAY_INTEGRITY_PACKAGE_NAME', '');
    vi.stubEnv('PLAY_INTEGRITY_SERVICE_ACCOUNT', '');
    const r = await verifyIntegrityToken('tok', 'r1');
    expect(r).toMatchObject({ configured: false, verdict: 'UNEVALUATED' });
  });
});
