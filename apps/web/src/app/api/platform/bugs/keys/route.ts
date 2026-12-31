/** Read-only keys for fetching bug reports with a script. The key itself is shown once, on creation. */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { createBugKey } from '@/server/bug-reports';
import { prisma } from '@/server/db';
import { requireObservabilityApi } from '@/server/observability/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const keys = await prisma.bugReportKey.findMany({
    orderBy: { createdAt: 'desc' }, take: 50,
    select: { id: true, label: true, createdAt: true, expiresAt: true, revokedAt: true, lastUsedAt: true },
  });
  return Response.json({ keys }, { headers: { 'Cache-Control': 'no-store' } });
}

const Body = z.object({ label: z.string().trim().min(2).max(60), days: z.number().int().min(1).max(365) }).strict();

export async function POST(req: NextRequest) {
  // A key reads every report without signing in, so making one needs a sign-in with the authenticator code.
  const gate = await requireObservabilityApi();
  if (gate instanceof Response) return gate;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Give the key a name and choose how long it works.' }, { status: 400 });
  const { token, key } = await createBugKey(body.data.label, body.data.days, gate.userId);
  await audit('bug_report_key.create', { actorId: gate.userId, actorRole: 'SUPER_ADMIN', entityType: 'BugReportKey', entityId: key.id, after: { label: key.label, expiresAt: key.expiresAt } });
  return Response.json({ token, id: key.id }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
