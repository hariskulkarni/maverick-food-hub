import { Download } from 'lucide-react';
import { requestLocale } from '@/i18n/request-locale';
import { RIDER_AGREEMENT } from '@/lib/rider-consent';
import { downloadPath } from '@/server/app-releases';
import { AgreementSections } from '@/app/rider/_components/agreement-sections';

/** The rider agreement, accepted before the download. A plain form, so it also works without JavaScript. */
export async function AgreementGate({ asked }: { asked: boolean }) {
  const text = RIDER_AGREEMENT.text[await requestLocale()];
  return (
    <section id="agreement" aria-labelledby="agreement-title" className="mt-10 scroll-mt-24 rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
      {asked && (
        <p role="status" className="mb-4 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
          Read and accept the rider agreement to download the app.
        </p>
      )}
      <h2 id="agreement-title" className="display text-lg font-bold sm:text-xl">{text.title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{text.intro}</p>
      <div tabIndex={0} role="region" aria-labelledby="agreement-title" className="mt-4 max-h-96 space-y-3 overflow-y-auto rounded-2xl border bg-muted/30 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <AgreementSections sections={text.sections} />
      </div>
      <form method="post" action={downloadPath('ANDROID', 'STABLE')} className="mt-4 space-y-4">
        <input type="hidden" name="version" value={RIDER_AGREEMENT.version} />
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" name="agree" value="yes" required className="size-5 shrink-0 accent-primary" />
          <span>{text.accept}</span>
        </label>
        <button type="submit" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground shadow-md sm:w-auto">
          <Download className="size-4" /> Accept and download
        </button>
      </form>
      <p className="mt-3 text-xs text-muted-foreground">Version {RIDER_AGREEMENT.version}</p>
    </section>
  );
}
