import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { areaOfPath, scrubPath } from '@/lib/bug-report';

describe('scrubPath', () => {
  it.each([
    ['https://flavrly.in/checkout?otp=123456#x', '/checkout'],
    ['/reset-password?token=abc', '/reset-password'],
    ['/trip/s3cret', '/trip/[code]'],
    ['/feedback/s3cret/done', '/feedback/[code]/done'],
    [`/x/${'a1'.repeat(25)}/y`, '/x/[code]/y'],
    ['/orders/cm1234567890abcdefghijklm', '/orders/cm1234567890abcdefghijklm'],
  ])('%s', (url, path) => expect(scrubPath(url)).toBe(path));
});

it('areaOfPath', () => {
  expect(['/admin', '/kitchen/menu', '/platform/bugs', '/rider/login', '/r/x', '/riders', '/administrator'].map(areaOfPath))
    .toEqual(['restaurant', 'kitchen', 'platform', 'rider-web', 'customer', 'customer', 'customer']);
});

describe('bug log', () => {
  const answer = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { origin: 'https://f.test', href: 'https://f.test/a' }, fetch: answer });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('notes same-origin failures without query, body or headers, and passes answers through', async () => {
    const { bugLog, watchRequests } = await import('@/lib/bug-log');
    watchRequests();
    watchRequests(); // a second mount must not wrap twice
    const bad = new Response('secret body', { status: 500, headers: { 'x-request-id': 'req-1' } });
    answer.mockResolvedValueOnce(bad).mockResolvedValueOnce(new Response('ok')).mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }));
    expect(await window.fetch('/api/pay?card=4111', { method: 'post', body: 'pin=9', headers: { Authorization: 'Bearer z' } })).toBe(bad);
    await window.fetch('/fine');
    await window.fetch('https://other.test/x');
    await expect(window.fetch('/gone')).rejects.toThrow('Failed to fetch');
    await expect(window.fetch('/stopped')).rejects.toThrow('x');
    await Promise.resolve();
    expect(bugLog().requests).toEqual([
      { at: expect.any(String), method: 'POST', path: '/api/pay', status: 500, requestId: 'req-1' },
      { at: expect.any(String), method: 'GET', path: '/gone', status: 0, requestId: null },
    ]);
  });

  it('keeps only the newest entries', async () => {
    const { bugLog, logError, logPage } = await import('@/lib/bug-log');
    for (let i = 0; i < 12; i++) { logError(`e${i}`); logPage(`/p${i}?q=1`); }
    expect(bugLog().errors.map((e) => e.message)).toEqual(Array.from({ length: 10 }, (_, i) => `e${i + 2}`));
    expect(bugLog().pages.at(-1)!.path).toBe('/p11');
  });
});
