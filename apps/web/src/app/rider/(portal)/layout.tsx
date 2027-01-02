/**
 * Rider web portal shell (/rider/*). Server gate: the rider cookie must resolve
 * to an active or paused, non-deleted RIDER with a live session; anything
 * else goes to /rider/login with a reason banner.
 */
import { redirect } from 'next/navigation';
import { getRiderPortalState } from '@/server/rider-portal';
import { PortalShell } from '../_components/portal-shell';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Rider portal',
  robots: { index: false, follow: false },
};

export default async function RiderPortalLayout({ children }: { children: React.ReactNode }) {
  const s = await getRiderPortalState();
  if (s.state !== 'ok') {
    redirect(s.state === 'signed_out' ? '/rider/login' : `/rider/login?reason=${s.state}`);
  }
  return (
    <PortalShell riderName={s.rider.name ?? 'Rider'} avatarUrl={s.rider.avatarUrl} expiresAt={s.expiresAt}>
      {s.pause && (
        <div role="alert" className="mb-5 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <p className="font-semibold">Your account is paused. You cannot go online or get orders.</p>
          <p className="mt-1"><span>Reason:</span> <span translate="no">{s.pause.reason}</span></p>
          <p className="mt-1">You can still see your pay, ask for a withdrawal and ask us to delete your account. If you do not agree, write to us in Messages or Help &amp; Support in the app.</p>
        </div>
      )}
      {children}
    </PortalShell>
  );
}
