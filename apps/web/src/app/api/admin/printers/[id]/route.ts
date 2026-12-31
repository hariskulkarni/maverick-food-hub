import { NextRequest } from 'next/server';
import { audit } from '@/server/audit';
import { prisma } from '@/server/db';
import { EditPrinter, printerProblem, savePrinter } from '@/server/printers';
import { parseOrJsonError } from '@/server/zod-helpers';
import { managedPrinter } from '../_manage';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const u = await managedPrinter((await params).id);
  if (u instanceof Response) return u;
  const body = parseOrJsonError(EditPrinter, await req.json().catch(() => null));
  if (body instanceof Response) return body;
  const { restaurantId: _r, ...data } = body;
  const problem = printerProblem({ ...u.printer, ...data } as Parameters<typeof printerProblem>[0]);
  if (problem) return Response.json({ error: problem, reason: 'invalid' }, { status: 400 });
  const { printer } = await savePrinter(u.printer.kind, u.printer.branchId, data, u.printer);
  await audit('restaurant.settings.update', { actorId: u.userId, restaurantId: u.restaurantId, entityType: 'Printer', entityId: printer.id, after: { changed: printer.name } });
  return Response.json({ printer });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const u = await managedPrinter((await params).id);
  if (u instanceof Response) return u;
  await prisma.printer.delete({ where: { id: u.printer.id } });
  await audit('restaurant.settings.update', { actorId: u.userId, restaurantId: u.restaurantId, entityType: 'Printer', entityId: u.printer.id, after: { removed: u.printer.name } });
  return Response.json({ ok: true });
}
