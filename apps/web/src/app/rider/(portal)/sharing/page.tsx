import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requestLocale } from '@/i18n/request-locale';
import { RIDER_AGREEMENT } from '@/lib/rider-consent';
import { formatAgo } from '@/lib/live-fleet';
import { SIGNAL_LOST_MS } from '@/lib/rider-device';
import { prisma } from '@/server/db';
import { loadDeviceHealth } from '@/server/rider-insights/devices';
import { getRiderPortalState } from '@/server/rider-portal';
import { DeviceFacts } from '@/components/live-tracking/device-status';
import { AgreementSections } from '../../_components/agreement-sections';
import { PageHeaderStatic } from '../../_components/page-header-static';

export const dynamic = 'force-dynamic';

/** What we share: the rider sees the same phone status about themselves as the Flavrly team does. */
export default async function RiderSharingPage() {
  const s = await getRiderPortalState();
  if (s.state !== 'ok') redirect('/rider/login');
  const profile = await prisma.riderProfile.findUnique({ where: { userId: s.rider.userId }, select: { id: true, isOnline: true } });
  const [seen, device] = profile
    ? await Promise.all([
        prisma.riderHeartbeat.findUnique({ where: { riderId: profile.id }, select: { lastSeenAt: true, lastLocationAt: true } }),
        loadDeviceHealth([profile.id]).then((m) => m.get(profile.id)),
      ])
    : [null, undefined];
  const now = Date.now();
  const { sections } = RIDER_AGREEMENT.text[await requestLocale()];
  return (
    <div className="space-y-4">
      <PageHeaderStatic title="What we share" intro="What the Flavrly Rider app sends while you work, and who sees it." />
      <section className="rounded-2xl border bg-card p-4 text-sm shadow-sm sm:p-5">
        <h2 className="font-semibold">{profile?.isOnline && !(seen && now - seen.lastSeenAt.getTime() <= SIGNAL_LOST_MS) ? 'You are online, but nothing is arriving from your phone. Open the Flavrly Rider app.' : profile?.isOnline ? 'You are online. The app is sharing your location and phone status.' : 'You are offline. The app shares your location only if you open a delivery you have not finished.'}</h2>
        <p className="mt-1 text-muted-foreground">This website never shares your location.</p>
        <p className="mt-1 text-muted-foreground">
          <span>{seen ? `Last contact ${formatAgo(seen.lastSeenAt.toISOString(), now)}` : 'No contact yet'}</span>{' · '}
          <span>{seen?.lastLocationAt ? `GPS fix ${formatAgo(seen.lastLocationAt.toISOString(), now)}` : 'No GPS fix yet'}</span>
        </p>
        {device && <div className="mt-3 border-t pt-3"><h3 className="mb-2 font-medium">The last phone status we have</h3><DeviceFacts device={device} now={now} /></div>}
      </section>
      {/* What we collect, who sees it, how to stop. */}
      <AgreementSections sections={[1, 3, 5].map((i) => sections[i]!)} />
      <Link href="/rider/agreement" className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">Read the full rider agreement</Link>
    </div>
  );
}
