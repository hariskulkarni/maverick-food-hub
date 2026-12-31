/** GET /api/platform/bugs: super admin list. ?status ?area ?role ?fingerprint ?before=<ISO time> */
import { NextRequest } from 'next/server';
import { requireSuperAdminApi } from '@/server/api-auth';
import { bugWhere } from '@/server/bug-reports';
import { prisma } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE = 50;

export async function GET(req: NextRequest) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const q = new URL(req.url).searchParams;
  const where = bugWhere(q);
  const before = new Date(q.get('before') ?? '');
  const [rows, counts] = await Promise.all([
    prisma.bugReport.findMany({
      where: Number.isNaN(before.getTime()) ? where : { AND: [where, { createdAt: { lt: before } }] },
      orderBy: { createdAt: 'desc' }, take: PAGE,
      select: { id: true, status: true, area: true, role: true, path: true, message: true, fingerprint: true, screenshotRef: true, release: true, createdAt: true },
    }),
    prisma.bugReport.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const same = await prisma.bugReport.groupBy({ by: ['fingerprint'], where: { fingerprint: { in: rows.map((r) => r.fingerprint) } }, _count: { _all: true } });
  const alike = new Map(same.map((g) => [g.fingerprint, g._count._all]));
  return Response.json(
    {
      rows: rows.map(({ screenshotRef, ...r }) => ({ ...r, message: r.message.slice(0, 300), hasPicture: Boolean(screenshotRef), alike: alike.get(r.fingerprint) ?? 1 })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
      more: rows.length === PAGE,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
