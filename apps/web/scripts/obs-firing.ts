/**
 * Prints the observability alerts that are currently FIRING (severity, rule key,
 * title, since). No secrets — alert titles/details are written by the alert
 * rules. Also when the alert check itself last ran: after 10 minutes without it the health checks say "degraded". Used by scripts/server-ops.sh status.
 *
 *   npx tsx scripts/obs-firing.ts
 */
import { prisma } from '../src/server/db';

async function main(): Promise<void> {
  const ran = await prisma.obsJobRun.findFirst({ where: { job: 'obs-alerts', status: 'SUCCESS' }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } });
  console.log(ran ? `  alert check last ran ${Math.round((Date.now() - ran.startedAt.getTime()) / 60_000)} min ago` : '  the alert check has never run');
  const rows = await prisma.obsAlert.findMany({
    where: { state: 'FIRING' },
    orderBy: [{ severity: 'asc' }, { firstFiredAt: 'asc' }],
    select: { severity: true, ruleKey: true, title: true, detail: true, firstFiredAt: true, acknowledgedAt: true },
  });
  if (!rows.length) {
    console.log('  none');
    return;
  }
  for (const a of rows) {
    const ack = a.acknowledgedAt ? ' (acknowledged)' : '';
    console.log(`  ${a.severity.padEnd(8)} ${a.ruleKey}  since ${a.firstFiredAt.toISOString()}${ack}`);
    console.log(`           ${a.title}`);
    if (a.detail) console.log(`           ${a.detail}`);
  }
}

main()
  .catch((e) => {
    console.error('  query failed:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
