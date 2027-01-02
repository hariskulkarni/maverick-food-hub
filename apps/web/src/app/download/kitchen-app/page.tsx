/** /download/kitchen-app — the Flavrly Kitchen Android app, for signed-in staff only. */
import { redirect, notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import { auth } from '@/server/auth';
import { KITCHEN_APP, formatBytes, getDownloadableRelease } from '@/server/app-releases';
import { appFile, DOWNLOAD_ROLES } from '@/server/staff-app-download';
import { Button } from '@/components/ui/button';

export const metadata = { title: 'Flavrly Kitchen app', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function KitchenAppPage() {
  const user = (await auth())?.user;
  if (!user) redirect('/login?next=/download/kitchen-app&mode=admin');
  if (!DOWNLOAD_ROLES.kitchen.includes(user.role)) notFound();
  const release = await getDownloadableRelease('ANDROID', 'STABLE', KITCHEN_APP);
  return (
    <main className="mx-auto max-w-lg space-y-5 p-6 py-12">
      <h1 className="display text-3xl font-semibold">Flavrly Kitchen for Android</h1>
      {release ? (
        <>
          <p className="text-muted-foreground">For the tablet or phone in the kitchen: new orders ring loudly, also with the screen off. It is not on Google Play. Do not pass the file on.</p>
          <Button asChild size="lg" className="w-full">
            <a href={appFile('kitchen')}><Download /> Download version {release.versionName}</a>
          </Button>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>Open this page on the kitchen’s Android tablet or phone and download the file.</li>
            <li>Tap the file. If Android asks, allow your browser to install apps.</li>
            <li>Sign in with a kitchen login: email, password and authenticator code. A restaurant admin makes one under Team.</li>
            <li>Open “Alarm check” in the app and tap “Ring now”.</li>
          </ol>
          <p className="break-all text-xs text-muted-foreground">{formatBytes(release.fileSize)} {release.sha256 && <>SHA-256 <code>{release.sha256}</code></>}</p>
          {release.releaseNotes && <p className="whitespace-pre-line text-sm" translate="no">{release.releaseNotes}</p>}
        </>
      ) : (
        <p className="text-muted-foreground">The app cannot be downloaded right now. Try again later.</p>
      )}
    </main>
  );
}
