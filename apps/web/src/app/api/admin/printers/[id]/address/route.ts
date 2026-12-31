import { audit } from '@/server/audit';
import { renewAddress } from '@/server/printers';
import { managedPrinter } from '../../_manage';

/** POST : a new secret address for a network printer, shown once. The old one stops working. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await managedPrinter((await params).id);
  if (u instanceof Response) return u;
  if (u.printer.kind !== 'NETWORK') return Response.json({ error: 'Only network printers have an address.', reason: 'invalid' }, { status: 400 });
  const token = await renewAddress(u.printer.id);
  await audit('restaurant.settings.update', { actorId: u.userId, restaurantId: u.restaurantId, entityType: 'Printer', entityId: u.printer.id, after: { newAddress: u.printer.name } });
  return Response.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
}
