import Link from 'next/link';
import { prisma } from '@/server/db';

/** Names the branches that checkout refuses delivery for: not on the map and without a delivery zone. */
export async function NoDeliveryNotice({ restaurantId }: { restaurantId: string }) {
  const branches = await prisma.branch.findMany({
    where: { restaurantId, OR: [{ latitude: null }, { longitude: null }, { latitude: 0, longitude: 0 }], deliveryZones: { none: { isActive: true } } },
    select: { id: true, name: true },
  });
  if (branches.length === 0) return null;
  return (
    <div role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
      <div className="font-semibold">Delivery is off: the location is not set on the map</div>
      <p className="mt-1">Delivery orders are refused here until you set the map pin or draw a delivery zone. Pickup keeps working.</p>
      <ul className="mt-1 list-disc pl-5">{branches.map((b) => <li key={b.id} translate="no">{b.name}</li>)}</ul>
      <Link href="/admin/settings?tab=branches" className="mt-2 inline-block font-semibold text-primary underline">Set the map pin</Link>
    </div>
  );
}
