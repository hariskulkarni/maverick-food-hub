/** Limiters count an IPv6 /64 as one caller; audit code keeps using clientIp(), which is unchanged. */
import { describe, it, expect } from 'vitest';
import { clientIp, ipLimitKey } from '@/server/http/client-ip';
import { rateLimit } from '@/server/http/rate-limit';

describe('ipLimitKey', () => {
  it.each([
    ['192.0.2.7', '192.0.2.7'],
    ['::ffff:192.0.2.7', '192.0.2.7'],
    ['::FFFF:c000:207', '192.0.2.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['fe80::1%en0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['unknown', 'unknown'],
    ['not:an:ip', 'not:an:ip'],
  ])('%s counts as %s', (ip, key) => expect(ipLimitKey(ip)).toBe(key));

  it('rateLimit shares one bucket across a /64; clientIp keeps the full address', async () => {
    const req = (ip: string) => new Request('http://x/', { headers: { 'x-real-ip': ip } });
    const opts = { name: 'ip-limit-key-test', limit: 1, windowMs: 60_000 };
    expect((await rateLimit(req('2001:db8:9:9::1'), opts)).ok).toBe(true);
    expect((await rateLimit(req('2001:db8:9:9::2'), opts)).ok).toBe(false);
    expect((await rateLimit(req('2001:db8:9:a::1'), opts)).ok).toBe(true);
    expect(clientIp(new Headers({ 'x-real-ip': '2001:db8:9:9::2' }))).toBe('2001:db8:9:9::2');
  });
});
