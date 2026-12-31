/**
 * Content-Security-Policy: next.config.mjs builds it and sends the public version everywhere;
 * middleware replaces it with a nonce version on staff, rider and login pages.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('next-auth', () => ({ default: () => ({ auth: h.auth }) }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));

import { middleware } from '@/middleware';
// @ts-ignore plain JS config
import nextConfig from '../next.config.mjs';

const CSP = 'content-security-policy';
const scripts = (csp: string) => csp.split('; ').find((d) => d.startsWith('script-src '))!;
const run = (p: string, role?: string, headers = {}) => {
  h.auth.mockResolvedValue(role ? { user: { id: 'u1', role } } : null);
  return middleware(new NextRequest(`http://localhost:3000${p}`, { headers }));
};
const publicCsp = async (): Promise<string> =>
  (await nextConfig.headers()).flatMap((r: any) => r.headers).find((x: any) => x.key === 'Content-Security-Policy').value;

beforeEach(() => {
  vi.stubGlobal('fetch', async () => Response.json({ on: false }));
  vi.stubEnv('STRICT_CSP', nextConfig.env.STRICT_CSP);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('policy builder', () => {
  it('has no eval in either policy, and they differ only in how inline scripts are allowed', async () => {
    const strict: string = nextConfig.env.STRICT_CSP;
    const loose = await publicCsp();
    expect(strict + loose).not.toContain('unsafe-eval');
    expect(scripts(strict)).not.toContain('unsafe-inline');
    expect(scripts(strict).replace("'nonce-{nonce}'", "'unsafe-inline'")).toBe(scripts(loose));
    expect(strict.replace("'nonce-{nonce}'", "'unsafe-inline'")).toBe(loose);
    for (const host of ['https://checkout.razorpay.com', 'https://verify.msg91.com', 'https://pass.hostnsoft.com']) expect(scripts(strict)).toContain(host);
  });

  it('lets both policies draw the map and its fallback', async () => {
    for (const csp of [nextConfig.env.STRICT_CSP as string, await publicCsp()]) {
      const part = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `))!;
      expect(part('connect-src')).toContain('https://tiles.openfreemap.org');
      expect(part('worker-src')).toBe("worker-src 'self' blob:");
      expect(part('img-src')).toContain('https://tile.openstreetmap.org');
    }
  });

  it('keeps eval for the development server', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(scripts(await publicCsp())).toContain("'unsafe-eval'");
  });

  it('is sent once: one entry for every path', async () => {
    const all = (await nextConfig.headers()).flatMap((r: any) => r.headers).filter((x: any) => x.key.toLowerCase() === CSP);
    expect(all).toHaveLength(1);
  });
});

describe('which policy a path gets', () => {
  it.each([
    ['/platform', 'SUPER_ADMIN'], ['/platform/riders', 'SUPER_ADMIN'], ['/platform/no-such-page', 'SUPER_ADMIN'],
    ['/admin', 'ADMIN'], ['/admin/orders/o1', 'ADMIN'], ['/kitchen', 'KITCHEN'], ['/kitchen/help', 'KITCHEN'],
    ['/api/admin/orders/o1/kot', 'KITCHEN'],
    ['/rider'], ['/rider/earnings'], ['/rider/login'],
    ['/login'], ['/login/invite-only'], ['/forgot-password'], ['/reset-password'], ['/confirm-email'], ['/r/some-place/login'],
  ])('%s: strict, same nonce for the page and the browser', async (p, role?: string) => {
    const res = await run(p, role, { cookie: 'a=b' });
    const csp = res.headers.get(CSP)!;
    expect(scripts(csp)).toMatch(/'nonce-[A-Za-z0-9+/=]{40,}'/);
    expect(scripts(csp)).not.toMatch(/unsafe|\{/);
    expect(res.headers.get(`x-middleware-request-${CSP}`)).toBe(csp);
    expect(res.headers.get('x-middleware-request-cookie')).toBe('a=b');
    expect((await run(p, role)).headers.get(CSP)).not.toBe(csp);
  });

  it.each([
    ['/'], ['/restaurants'], ['/r/some-place'], ['/checkout'], ['/profile', 'CUSTOMER'], ['/orders', 'CUSTOMER'],
    ['/rider-app'], ['/signup/rider'], ['/login/no-such-page'], ['/no-such-page'], ['/r/some-place/login/x'], ['/api/admin/orders'],
  ])('%s: the public policy from next.config.mjs', async (p, role?: string) => {
    const res = await run(p, role);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get(CSP)).toBeNull();
    expect(res.headers.get('x-middleware-override-headers')).toBeNull();
  });
});

describe('strict pages are rendered per request (a static page has no nonce and stays dead)', () => {
  const app = path.join(__dirname, '../src/app');
  const read = (f: string) => readFileSync(path.join(app, f), 'utf8');

  it('an unknown address in a staff area does not reach the static root 404', () => {
    for (const area of ['admin', 'kitchen', 'platform', 'rider/(portal)']) {
      const src = read(`${area}/[...missing]/page.tsx`);
      expect(src).toContain("dynamic = 'force-dynamic'");
      expect(src).toContain('notFound()');
    }
  });

  it('every layout above them reads the request, and no page opts back into static', () => {
    for (const area of ['admin', 'kitchen', 'platform', '(customer)']) expect(read(`${area}/layout.tsx`)).toContain('await auth()');
    for (const f of ['rider/(portal)/layout.tsx', 'rider/login/page.tsx']) expect(read(f)).toContain("dynamic = 'force-dynamic'");
    const dirs = ['admin', 'kitchen', 'platform', 'rider', '(customer)/login', '(customer)/forgot-password', '(customer)/reset-password', '(customer)/r/[slug]/login'];
    for (const dir of dirs) {
      expect(existsSync(path.join(app, dir))).toBe(true);
      for (const f of readdirSync(path.join(app, dir), { recursive: true }) as string[]) {
        if (/(page|layout)\.tsx$/.test(f)) expect(read(`${dir}/${f}`), f).not.toMatch(/generateStaticParams|force-static|dynamic = 'error'|revalidate = [1-9]/);
      }
    }
  });
});
