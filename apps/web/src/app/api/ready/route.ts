import { prisma } from '@/server/db';
import { log } from '@/server/log';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true });
  } catch (e) {
    // Public endpoint: the driver's message names the database host and user.
    log.error({ err: (e as Error).message }, 'readiness check failed');
    return Response.json({ ok: false, error: 'database unavailable' }, { status: 503 });
  }
}
