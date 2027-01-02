'use client';
/** Payment test mode as people see it: the notice on every page, the note on a test order, and the badge beside its code. */
import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { FlaskConical } from 'lucide-react';
import { cn, isTestCode } from '@/lib/utils';

const STAFF = /^\/(admin|kitchen|platform|rider)(\/|$)/;
const LOOK_EVERY_MS = 45_000;

export function TestNote({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div role="status" className={cn('flex items-start gap-2 rounded-lg border border-warning bg-warning/15 px-3 py-2 text-sm font-medium text-foreground print:hidden', className)}>
      <FlaskConical aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * In the root layout, which is drawn again only on a full load or a refresh. So a page that stays open asks for the
 * mode itself, and a switch loads the new state of the whole page, the checkout included.
 */
export function TestModeNotice({ on }: { on: boolean }) {
  const router = useRouter();
  const staff = STAFF.test(usePathname() ?? '');
  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      const r = await fetch('/api/payment-mode', { cache: 'no-store' }).catch(() => null);
      const now: { test?: boolean } | null = r?.ok ? await r.json().catch(() => null) : null;
      if (typeof now?.test === 'boolean' && now.test !== on) router.refresh();
    };
    const timer = setInterval(look, LOOK_EVERY_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [on, router]);
  if (!on) return null;
  return (
    <TestNote className="justify-center rounded-none border-x-0 border-t-0">
      {staff
        ? 'Test mode. New orders are for testing and marked Test. No real money is taken.'
        : 'Test mode. Orders placed now are not cooked or delivered, and no real money is taken.'}
    </TestNote>
  );
}

/** On the page of one order. It goes by the order, so it stays after the platform is live again. */
export function TestOrderNote({ className }: { className?: string }) {
  return <TestNote className={className}>Test order. It is not cooked or delivered, and no real money is taken.</TestNote>;
}

/** Nothing for a real order. */
export function TestBadge({ code, className }: { code: string | null | undefined; className?: string }) {
  if (!isTestCode(code)) return null;
  return <span className={cn('inline-flex shrink-0 items-center rounded-full border border-warning bg-warning/20 px-2 py-0.5 font-sans text-[11px] font-semibold leading-4 tracking-normal text-foreground', className)}>Test</span>;
}
