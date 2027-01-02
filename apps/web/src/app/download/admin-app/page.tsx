/** /download/admin-app — the Flavrly Admin Android app, for signed-in staff only. */
import { redirect, notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import { auth } from '@/server/auth';
import { ADMIN_APP, formatBytes, getDownloadableRelease } from '@/server/app-releases';
import { ADMIN_APP_FILE } from '@/server/admin-app-download';
import { ADMIN_APP_ROLES } from '@/server/sessions';
import { Button } from '@/components/ui/button';

export const metadata = { title: 'Flavrly Admin app', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function AdminAppPage() {
  const user = (await auth())?.user;
  if (!user) redirect('/login?next=/download/admin-app&mode=admin');
  if (!ADMIN_APP_ROLES.includes(user.role)) notFound();
  const release = await getDownloadableRelease('ANDROID', 'STABLE', ADMIN_APP);
  return (
    <main className="mx-auto max-w-lg space-y-5 p-6 py-12">
      <h1 className="display text-3xl font-semibold">Flavrly Admin for Android</h1>
      {release ? (
        <>
          <p className="text-muted-foreground">For restaurant admins and the Flavrly team. It is not on Google Play. Do not pass the file on.</p>
          <Button asChild size="lg" className="w-full">
            <a href={ADMIN_APP_FILE}><Download /> Download version {release.versionName}</a>
          </Button>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>Open this page on your Android phone and download the file.</li>
            <li>Tap the file. If Android asks, allow your browser to install apps.</li>
            <li>Sign in with the same email, password and authenticator code as here.</li>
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
