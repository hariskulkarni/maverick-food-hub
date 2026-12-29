/** Production settings that are missing, copied unchanged from an example file, or unsafe on the live site. Names only. */
export function envProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.NODE_ENV !== 'production' || env.NEXT_PHASE === 'phase-production-build') return [];
  const problems: string[] = [];
  const isExample = (v?: string) => !!v && /replace[-_]?me|change[-_]?me/i.test(v);
  if (!env.NEXTAUTH_SECRET && !env.AUTH_SECRET) problems.push('NEXTAUTH_SECRET is not set');
  for (const k of ['NEXTAUTH_SECRET', 'AUTH_SECRET', 'GATE_TOKEN_SECRET', 'DEMO_GATE_SECRET', 'INTERNAL_CRON_SECRET', 'INTEGRATION_ENCRYPTION_KEY']) {
    if (isExample(env[k])) problems.push(`${k} still has the value from the example file`);
  }
  const site = `${env.NEXTAUTH_URL ?? ''} ${env.NEXT_PUBLIC_SITE_URL ?? ''}`;
  if (env.DEMO_MODE === 'true' && /\/\/(www\.|portal\.)?flavrly\.in(?![\w.])/i.test(site)) {
    problems.push('DEMO_MODE is on for the live site');
  }
  return problems;
}
