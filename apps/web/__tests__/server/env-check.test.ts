/** Unsafe production settings stop the server; seeds hold no password. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { envProblems } from '@/server/env-check';
import { register } from '@/instrumentation';

const web = path.resolve(__dirname, '../..');
const prod = { NODE_ENV: 'production', NEXTAUTH_SECRET: 'k'.repeat(44), NEXTAUTH_URL: 'https://flavrly.in' } as NodeJS.ProcessEnv;
afterEach(() => vi.unstubAllEnvs());

describe('envProblems', () => {
  it('accepts real settings, development and the build', () => {
    expect(envProblems(prod)).toEqual([]);
    expect(envProblems({ NODE_ENV: 'development' })).toEqual([]);
    expect(envProblems({ NODE_ENV: 'production', NEXT_PHASE: 'phase-production-build' })).toEqual([]);
    expect(envProblems({ ...prod, DEMO_MODE: 'true', NEXTAUTH_URL: 'https://demo.flavrly.in' })).toEqual([]);
  });
  it('refuses a missing secret and demo mode on the live site', () => {
    expect(envProblems({ NODE_ENV: 'production' })).toHaveLength(1);
    expect(envProblems({ ...prod, DEMO_MODE: 'true' })).toHaveLength(1);
  });
  it('refuses every secret an example file ships with, without printing it', () => {
    for (const file of ['../../deploy/.env.production.example', '.env.example', '.env.demo.example']) {
      const text = readFileSync(path.join(web, file), 'utf8');
      const value = /^NEXTAUTH_SECRET="?([^"\n]+)/m.exec(text)![1];
      const found = envProblems({ ...prod, NEXTAUTH_SECRET: value });
      expect(found).toHaveLength(1);
      expect(found[0]).not.toContain(value);
    }
  });
  it('stops the server at start', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_SECRET', 'REPLACE_ME');
    await expect(register()).rejects.toThrow('Refusing to start');
  });
});

it('seeds hash only passwords that come from the environment', () => {
  for (const f of readdirSync(path.join(web, 'prisma')).filter((n) => n.endsWith('.ts'))) {
    expect(readFileSync(path.join(web, 'prisma', f), 'utf8'), f).not.toMatch(/argon2\.hash\((?!seedPassword\()/);
  }
});
