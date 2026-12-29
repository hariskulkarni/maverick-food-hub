/** Signing out drops this browser's push subscription first, and can never be held up by it. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropPushBeforeSignOut } from '@/lib/push-client';

const unsubscribe = vi.fn(async () => true);
const fetchFn = vi.fn((..._a: any[]) => Promise.resolve({ ok: true }));
let sub: any;

beforeEach(() => {
  vi.clearAllMocks();
  sub = { endpoint: 'https://fcm.googleapis.com/x', unsubscribe };
  vi.stubGlobal('window', { PushManager: 1, Notification: 1 });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } });
  vi.stubGlobal('fetch', fetchFn);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('dropPushBeforeSignOut', () => {
  it('removes it on the server and in the browser', async () => {
    await dropPushBeforeSignOut();
    expect(fetchFn).toHaveBeenCalledWith('/api/push/unsubscribe', expect.objectContaining({ body: JSON.stringify({ endpoint: sub.endpoint }) }));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('does nothing without a subscription', async () => {
    sub = null;
    await dropPushBeforeSignOut();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it('a hanging request still clears the browser and lets sign-out go on', async () => {
    vi.useFakeTimers();
    fetchFn.mockReturnValueOnce(new Promise(() => {}));
    const done = dropPushBeforeSignOut();
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

it('every web sign-out drops push before the session ends', () => {
  const src = path.resolve(__dirname, '../../src');
  const files = fs.readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
    .map((f) => [f, fs.readFileSync(path.join(src, f), 'utf8')] as const)
    .filter(([, s]) => /import \{[^}]*\bsignOut\b[^}]*\} from 'next-auth\/react'/.test(s));
  expect(files.length).toBeGreaterThanOrEqual(4);
  for (const [f, s] of files) expect(s, f).toMatch(/dropPushBeforeSignOut\(\)[^]{0,40}signOut\(/);
});
