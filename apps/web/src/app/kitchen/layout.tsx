import { PageSlot } from '@/components/page-slot';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { brand } from '@/lib/brand';
import { LanguageSwitch } from '@/i18n/provider';
import { LogoutButton } from '../(customer)/profile/logout-button';

export default async function KitchenLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user || !['KITCHEN', 'ADMIN'].includes(session.user.role)) redirect('/login?next=/kitchen&mode=admin');
  return (
    // Width-clamped so the order-board's horizontal column scroller
    // (which is the intended behaviour at the .overflow-x-auto child
    // level) never bleeds into a page-level horizontal scrollbar on
    // phones.
    <div className="min-h-dvh max-w-[100vw] overflow-x-hidden">
      <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-0 sm:gap-x-4 border-b bg-card px-4 py-1">
        <Link href="/kitchen" className="display text-lg font-bold text-primary">{brand.name}</Link>
        <span className="hidden text-xs text-muted-foreground sm:inline">Kitchen</span>
        <Link href="/kitchen/menu" className="ml-auto text-sm font-medium text-muted-foreground hover:text-foreground">Sold out</Link>
        <Link href="/kitchen/training" className="text-sm font-medium text-muted-foreground hover:text-foreground">Training</Link>
        <Link href="/download/kitchen-app" className="text-sm font-medium text-muted-foreground hover:text-foreground">Get the Android app</Link>
        <Link href="/kitchen/help" className="text-sm text-muted-foreground hover:text-foreground">Help</Link>
        <LanguageSwitch />
        <span className="hidden min-w-0 text-sm truncate sm:inline" translate="no">{session.user.name}</span>
        {/* w-auto + shrink-0: the shared button is w-full (sidebar use), which
            pushed it past the right edge of a 390px phone header. */}
        <LogoutButton className="w-auto shrink-0" />
      </header>
      <main className="p-4 max-w-full"><PageSlot>{children}</PageSlot></main>
    </div>
  );
}
