/** The staff host must serve its own static files: the browser blocks them when they are redirected to the customer host. */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next-auth', () => ({ default: () => ({ auth: async () => null }) }));
vi.mock('@/server/auth.config', () => ({ authEdgeConfig: {} }));

import { middleware } from '@/middleware';
import { PORTAL_HOST, PUBLIC_HOST } from '@/server/hosts';

const visit = async (p: string) => (await middleware(new NextRequest(`https://${PORTAL_HOST}${p}`, { headers: { host: PORTAL_HOST } }))).headers.get('location');

afterEach(() => vi.unstubAllEnvs());

// The matcher in src/middleware.ts leaves these out.
const UNMATCHED = /^\/(?:uploads\/|manifest\.webmanifest$|favicon\.ico$|push-sw\.js$|sw\.js$)/;
const files = readdirSync(path.resolve('public'), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.startsWith('.'))
  .map((f) => `/${path.relative(path.resolve('public'), path.join(f.parentPath, f.name))}`)
  .filter((f) => !UNMATCHED.test(f));

it('no file of public/ is sent to the customer host, and the demo gate lets them through', async () => {
  expect(files).toContain('/sounds/kitchen.mp3');
  for (const demo of ['false', 'true']) {
    vi.stubEnv('DEMO_MODE', demo);
    for (const f of [...files, '/uploads/a/1.mp4', '/uploads/a/1.gif', '/uploads/a/1.mov']) expect([f, await visit(f)]).toEqual([f, null]);
  }
});

it('a customer page still goes to the customer host', async () => {
  expect(await visit('/about')).toBe(`https://${PUBLIC_HOST}/about`);
});
