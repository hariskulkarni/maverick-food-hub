import { NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { CreatePrinter, listPrinters, printerProblem, printerStaff, savePrinter } from '@/server/printers';
import { parseOrJsonError } from '@/server/zod-helpers';

export const dynamic = 'force-dynamic';
const MAX_PRINTERS = 30;

/** GET /api/admin/printers?restaurantId=… : the branches and saved printers of one restaurant. */
export async function GET(req: NextRequest) {
  const staff = await printerStaff(req.nextUrl.searchParams.get('restaurantId'));
  if (staff instanceof Response) return staff;
  const [branches, printers] = await Promise.all([
    prisma.branch.findMany({ where: { restaurantId: staff.restaurantId }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } }),
    listPrinters({ branch: { restaurantId: staff.restaurantId } }),
  ]);
  return Response.json({ branches, printers }, { headers: { 'Cache-Control': 'no-store' } });
}

/** POST /api/admin/printers : saves a new printer. A network printer's secret is in this one answer only. */
export async function POST(req: NextRequest) {
  const raw = await req.json().catch(() => null);
  const staff = await printerStaff(typeof raw?.restaurantId === 'string' ? raw.restaurantId : null);
  if (staff instanceof Response) return staff;
  const body = parseOrJsonError(CreatePrinter, raw);
  if (body instanceof Response) return body;
  const { restaurantId: _r, branchId, kind, ...data } = body;
  const branch = await prisma.branch.findFirst({ where: { id: branchId, restaurantId: staff.restaurantId }, select: { id: true, _count: { select: { printers: true } } } });
  if (!branch) return Response.json({ error: 'Branch not found.', reason: 'not_found' }, { status: 404 });
  const problem = printerProblem(body) ?? (branch._count.printers >= MAX_PRINTERS ? `A branch can have ${MAX_PRINTERS} printers. Remove one you no longer use.` : null);
  if (problem) return Response.json({ error: problem, reason: 'invalid' }, { status: 400 });
  const saved = await savePrinter(kind, branchId, data);
  await audit('restaurant.settings.update', { actorId: staff.userId, restaurantId: staff.restaurantId, entityType: 'Printer', entityId: saved.printer.id, after: { added: saved.printer.name, kind } });
  return Response.json(saved, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
