/**
 * Shared by the demo-data seeds (seed.ts, seed-brand-mavericks.ts,
 * seed-rider-features.ts). The content seeds (help, training) create no accounts
 * and may run in production.
 */
import { randomBytes } from 'node:crypto';

/** Demo accounts and orders must never reach the real site. Call first in main(). */
export function refuseProductionSeed(env: NodeJS.ProcessEnv = process.env): void {
  const site = `${env.NEXTAUTH_URL ?? ''} ${env.NEXT_PUBLIC_SITE_URL ?? ''}`;
  const liveHost = /\/\/(www\.|portal\.)?flavrly\.in(?![\w.])/i.test(site);
  if (liveHost || (env.NODE_ENV === 'production' && env.DEMO_MODE !== 'true')) {
    throw new Error('Refusing to seed demo data: this looks like production.');
  }
}

const generated = new Map<string, string>();

/** The password from the environment, else a random one, shown only in an interactive terminal. */
export function seedPassword(name: 'SEED_SUPER_PASSWORD' | 'SEED_ADMIN_PASSWORD' | 'SEED_KITCHEN_PASSWORD'): string {
  const fromEnv = process.env[name] || generated.get(name);
  if (fromEnv) return fromEnv;
  const pw = randomBytes(12).toString('base64url');
  generated.set(name, pw);
  // Not in CI logs or redirected output.
  console.log(process.stdout.isTTY ? `  ${name} not set, generated: ${pw}` : `  ${name} not set, a random one was used. Set it and run again to sign in.`);
  return pw;
}
