import { usablePrinter } from '@/server/printers';

/** The printer, for someone who may change it. Kitchen staff may only print with it. */
export async function managedPrinter(id: string) {
  const u = await usablePrinter(id);
  if (u instanceof Response || u.manage) return u;
  return Response.json({ error: 'Only a restaurant admin or an admin assistant can set up printers.', reason: 'role' }, { status: 403 });
}
