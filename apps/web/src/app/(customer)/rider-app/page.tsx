/**
 * /rider-app — Flavrly Rider app install + onboarding landing page.
 *
 * Riders (and the curious) land here from links broadcast in WhatsApp groups
 * or referral codes. The page has 4 jobs:
 *   1. Make downloading the APK trivially easy — big CTA, file size, version,
 *      and a server-rendered QR code so desktop visitors can scan with phone.
 *   2. Walk a first-timer through the 3-step install (Download → Allow install
 *      from Chrome → Open).
 *   3. Say that the application comes first: without an approval no sign-in code is sent.
 *   4. Teach them the 5-step rider flow (Sign in → Online → Accept → Pickup →
 *      Deliver) so the first delivery isn't scary.
 *
 * The APK comes from the active AppRelease (published at /platform/app-releases)
 * via the counted /download/rider-app route; version, size, date, notes and
 * SHA-256 are real release data (see components/rider/app-download-card).
 *
 * SEO: full metadata + Open Graph so the link shares cleanly on WhatsApp / FB.
 * Mobile-first (riders are on phones); a desktop layout shows the QR alongside.
 */
import { brand } from '@/lib/brand';
import { legal } from '@/lib/legal';
import { qrPngDataUrl } from '@/server/qr-image';
import { Download, Smartphone, MapPin, ShieldCheck, Phone, Sparkles, LogIn, ClipboardList } from 'lucide-react';
import Link from 'next/link';
import { downloadPath, formatBytes, getRiderAppDownloadInfo } from '@/server/app-releases';
import { AppDownloadCard } from '@/components/rider/app-download-card';
import { BrandMark } from '@/components/brand-mark';
import { riderAgreementAccepted } from '@/server/agreement-cookie';
import { AgreementGate } from './agreement-gate';
import { RegistrationSteps } from './registration-steps';
import { InstallGuide } from './install-guide';
import { UsageTutorial } from './usage-tutorial';
import { EarningsCalculator } from './earnings-calculator';
import { Faq } from './faq';
import { Reveal } from './reveal';
import { CopyLinkButton } from './copy-link-button';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const title = `Become a ${brand.name} rider — download the app`;
  const description = `Deliver with ${brand.name}. Choose when you go online and get paid per delivery.`;
  return {
    title,
    description,
    keywords: ['rider app', 'delivery rider', 'food delivery jobs', 'flexible income', 'Guntur rider', brand.name],
    openGraph: {
      title,
      description,
      type: 'website',
      images: [{ url: '/icon-180.png', width: 180, height: 180 }],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function RiderAppPage({ searchParams }: { searchParams: Promise<{ download?: string }> }) {
  const { download } = await searchParams;
  const info = await getRiderAppDownloadInfo();
  const release = info.android;
  const agreed = await riderAgreementAccepted();
  const apkHref = release ? (agreed ? downloadPath('ANDROID', 'STABLE') : '#agreement') : null;
  const sizeLabel = formatBytes(release?.fileSize);
  const qrPng = release ? await qrPngDataUrl(release.downloadUrl, 320) : null;

  return (
    <main className="min-h-dvh overflow-x-hidden">
      {download === 'accepted' && release && agreed && <meta httpEquiv="refresh" content={`1;url=${apkHref}`} />}
      {/* ─── HERO ────────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden">
        {/* Decorative gradient blobs */}
        <div aria-hidden className="pointer-events-none absolute -top-32 -left-32 size-[480px] rounded-full bg-primary/20 blur-3xl float-soft-slow" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 size-[480px] rounded-full bg-secondary/30 blur-3xl float-soft" />

        <div className="container relative grid gap-10 py-12 md:py-20 lg:grid-cols-2 lg:gap-16 items-center">
          {/* Left: copy + CTA */}
          <div className="reveal-stagger">
            <div>
              <BrandMark className="text-xl mb-6" />
              <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                <Sparkles className="size-3.5" /> Android app{release ? ` · v${release.versionName}` : ''}
              </div>
            </div>
            <h1 className="display mt-4 text-4xl md:text-5xl lg:text-6xl font-bold leading-[1.05] tracking-tight">
              Deliver on your own time.<br />
              <span className="text-primary">Get paid per delivery.</span>
            </h1>
            <p className="mt-5 text-base md:text-lg text-muted-foreground max-w-xl">
              Go online when you want to work. The app shows what each delivery pays before you accept it, and keeps
              a record of your earnings and payouts.
            </p>

            <div className="mt-5 max-w-xl rounded-2xl border-2 border-primary/30 bg-primary/5 p-4">
              <p className="font-bold">New rider? Apply first.</p>
              <p className="mt-1 text-sm text-muted-foreground">The app sends its sign-in code only to approved riders.</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                <Link href="/signup/rider" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 font-bold text-primary-foreground"><ClipboardList className="size-4" /> Apply to ride</Link>
                <a href="#register" className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">See the 5 steps</a>
              </div>
            </div>
            <div className="mt-7 flex flex-col sm:flex-row gap-3">
              {apkHref ? (
                <a
                  href={apkHref}
                  className="group inline-flex items-center justify-center gap-3 rounded-full bg-primary px-7 py-4 text-base font-bold text-primary-foreground shadow-lg shadow-primary/30 hover:shadow-xl hover:shadow-primary/40 transition-shadow"
                >
                  <Download className="size-5 group-hover:animate-bounce" />
                  Download the Rider app
                  {sizeLabel && <span className="hidden sm:inline text-xs font-medium opacity-80">· {sizeLabel} · Android</span>}
                </a>
              ) : (
                <a
                  href="#download"
                  className="inline-flex items-center justify-center gap-3 rounded-full bg-primary/60 px-7 py-4 text-base font-bold text-primary-foreground"
                >
                  <Download className="size-5" /> Download details
                </a>
              )}
              {release && <CopyLinkButton url={release.downloadUrl} />}
            </div>
            {(!apkHref || download === 'unavailable') && (
              <p className="mt-2 text-xs text-warning flex items-center gap-1.5" role="status">
                <span className="inline-block size-1.5 rounded-full bg-warning animate-pulse" />
                There is no version of the app to download right now.
              </p>
            )}
            {sizeLabel && <p className="mt-2 text-xs text-muted-foreground sm:hidden">{sizeLabel} · Android only · Free</p>}
            <p className="mt-3 text-sm text-muted-foreground">
              Already a rider?{' '}
              <Link href="/rider/login" className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline">
                <LogIn className="size-3.5" /> Sign in to the rider web portal
              </Link>{' '}
              for earnings, payouts, documents and shifts.
            </p>
          </div>

          {/* Right: phone mockup + QR */}
          <div>
            <div className="grid gap-6 sm:grid-cols-[1fr_240px] items-center">
              {/* Phone mockup */}
              <div className="relative mx-auto w-full max-w-[280px] phone-tilt">
                <div className="relative aspect-[9/19.5] w-full rounded-[2.5rem] border-[8px] border-foreground/80 bg-gradient-to-br from-primary via-primary to-berry shadow-2xl overflow-hidden">
                  {/* Notch */}
                  <div className="absolute top-2 left-1/2 -translate-x-1/2 h-5 w-24 rounded-full bg-foreground/80 z-10" />
                  {/* Screen */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-6 text-center">
                    <div className="grid size-16 place-items-center rounded-2xl bg-white/15 backdrop-blur mb-4 burst">
                      <Smartphone className="size-8" />
                    </div>
                    <div className="display text-xl font-bold leading-tight">You&apos;re online</div>
                    <div className="mt-1 text-xs text-white/80 inline-flex items-center gap-1">
                      <span className="size-1.5 rounded-full bg-pop pulse-soft" /> Looking for orders
                    </div>
                    <div className="mt-8 text-[10px] uppercase tracking-wider text-white/70">Example screen</div>
                  </div>
                </div>
              </div>

              {/* QR for desktop visitors */}
              <div className="text-center sm:text-left">
                {qrPng && <div className="hidden sm:block">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Scan to install</div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrPng} alt={`QR code to download the ${brand.name} Rider app`} width={200} height={200} className="rounded-2xl border bg-white p-2 shadow-md" />
                  <p className="mt-2 text-[11px] text-muted-foreground max-w-[200px]">Point your Android phone&apos;s camera at this code.</p>
                </div>}
                <div className="sm:hidden inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <Phone className="size-3.5" /> You&apos;re on a phone — tap the download button.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── HOW TO JOIN ───────────────────────────────────────────────────── */}
      <section id="register" className="scroll-mt-20 border-y bg-muted/20">
        <div className="container py-16 md:py-20">
          <Reveal>
            <div className="max-w-2xl mb-10">
              <div className="text-xs font-semibold uppercase tracking-wider text-primary">How to join</div>
              <h2 className="display mt-1 text-3xl md:text-4xl font-bold">Become a rider in five steps</h2>
              <p className="mt-3 text-muted-foreground">Start with the application. The app works for you after we have approved it.</p>
            </div>
          </Reveal>
          <RegistrationSteps />
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link href="/signup/rider" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary px-7 font-bold text-primary-foreground"><ClipboardList className="size-5" /> Apply to ride</Link>
            <Link href="/rider/login" className="inline-flex min-h-12 items-center justify-center rounded-full border-2 border-primary/40 px-7 font-semibold text-primary">Check my application</Link>
          </div>
        </div>
      </section>

      {/* ─── INSTALL GUIDE ─────────────────────────────────────────────────── */}
      <section id="install" className="container py-16 md:py-20">
        <Reveal>
          <div className="max-w-2xl mb-10">
            <div className="text-xs font-semibold uppercase tracking-wider text-primary">Get set up</div>
            <h2 className="display mt-1 text-3xl md:text-4xl font-bold">Install the app</h2>
            <p className="mt-3 text-muted-foreground">
              Install it straight from this site. The app tells you when an update is out.
            </p>
          </div>
        </Reveal>
        <InstallGuide apkUrl={apkHref} sizeLabel={sizeLabel} sha256={release?.sha256 ?? null} versionName={release?.versionName ?? null} />
        {release && !agreed && <AgreementGate asked={download === 'agreement'} />}
        {download === 'accepted' && release && agreed && (
          <p role="status" className="mt-10 rounded-2xl border border-success/30 bg-success/10 p-4 text-sm">
            Thank you. Your download is starting. If it does not, tap the download button below.
          </p>
        )}
        <AppDownloadCard id="download" info={info} className="mt-10 scroll-mt-24" />
      </section>

      {/* ─── USAGE TUTORIAL ────────────────────────────────────────────────── */}
      <section id="how-it-works" className="border-y bg-muted/20">
        <div className="container py-16 md:py-20">
          <Reveal>
            <div className="max-w-2xl mb-10">
              <div className="text-xs font-semibold uppercase tracking-wider text-primary">Your first delivery</div>
              <h2 className="display mt-1 text-3xl md:text-4xl font-bold">Five steps, from sign-in to delivered</h2>
              <p className="mt-3 text-muted-foreground">
                Tap through the steps below — each one shows an example of the screen.
              </p>
            </div>
          </Reveal>
          <UsageTutorial />
        </div>
      </section>

      {/* ─── EARNINGS ──────────────────────────────────────────────────────── */}
      <section id="earnings" className="container py-16 md:py-20">
        <Reveal>
          <div className="max-w-2xl mb-10">
            <div className="text-xs font-semibold uppercase tracking-wider text-primary">What you earn</div>
            <h2 className="display mt-1 text-3xl md:text-4xl font-bold">What a delivery pays</h2>
            <p className="mt-3 text-muted-foreground">
              Drag the slider to see how distance, surge and tier add up at the platform&apos;s default rates. The rate
              where you ride can differ; the app shows the exact amount before you accept.
            </p>
          </div>
        </Reveal>
        <EarningsCalculator />
      </section>

      {/* ─── SAFETY ────────────────────────────────────────────────────────── */}
      <Reveal>
        <section className="border-y bg-gradient-to-br from-primary/5 via-background to-secondary/10">
          <div className="container py-16 md:py-20">
            <div className="max-w-2xl mb-10">
              <div className="text-xs font-semibold uppercase tracking-wider text-primary">Safety, built in</div>
              <h2 className="display mt-1 text-3xl md:text-4xl font-bold">Tools for when something goes wrong</h2>
            </div>
            <div className="grid gap-5 md:grid-cols-2 reveal-stagger">
              <Pillar icon={ShieldCheck} title="SOS button" body="It opens 112 for you, tries to alert our team and to text the emergency contacts you saved, and shows you who was reached. In danger, always call 112 first." />
              <Pillar icon={MapPin} title="Share my trip" body="Make a live-location link in the app's Safety Centre and send it to someone you trust. It works for 4 hours." />
            </div>
          </div>
        </section>
      </Reveal>

      {/* ─── FAQ ───────────────────────────────────────────────────────────── */}
      <section className="container py-16 md:py-20">
        <Reveal>
          <div className="max-w-2xl mb-10">
            <div className="text-xs font-semibold uppercase tracking-wider text-primary">FAQ</div>
            <h2 className="display mt-1 text-3xl md:text-4xl font-bold">Questions, answered</h2>
          </div>
        </Reveal>
        <Faq />
      </section>

      {/* ─── FINAL CTA ─────────────────────────────────────────────────────── */}
      <section className="border-t bg-gradient-to-br from-primary via-primary to-berry text-primary-foreground">
        <div className="container py-16 md:py-20 text-center">
          <Reveal>
            <h2 className="display text-3xl md:text-4xl font-bold">Ready when you are.</h2>
            <p className="mt-3 text-base md:text-lg text-primary-foreground/85 max-w-xl mx-auto">
              Apply first. Once you are approved, install the app, upload your documents and go online.
            </p>
            <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
              <a
                href={apkHref ?? '#download'}
                className="inline-flex items-center justify-center gap-3 rounded-full bg-white px-7 py-4 text-base font-bold text-primary shadow-xl hover:scale-[1.02] transition-transform"
              >
                <Download className="size-5" /> Download the Rider app{sizeLabel ? ` · ${sizeLabel}` : ''}
              </a>
              {legal.supportPhone && (
                <a
                  href={`tel:${legal.supportPhone.replace(/[^+\d]/g, '')}`}
                  className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-white/60 px-7 py-4 text-base font-semibold hover:bg-white/10 transition-colors"
                >
                  <Phone className="size-5" /> {legal.supportPhone}
                </a>
              )}
            </div>
          </Reveal>
        </div>
      </section>
    </main>
  );
}

function Pillar({ icon: Icon, title, body }: { icon: any; title: string; body: string }) {
  return (
    <div className="rounded-2xl border bg-card p-6 shadow-sm">
      <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary mb-4">
        <Icon className="size-6" />
      </div>
      <h3 className="display text-lg font-bold">{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{body}</p>
    </div>
  );
}
