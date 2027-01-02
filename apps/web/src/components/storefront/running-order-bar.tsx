'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bike, ChevronRight, KeyRound } from 'lucide-react';
import { isUnpaid } from '@/lib/kot';
import type { RunningOrder } from '@/lib/running-order';
import { customerStatusLabel } from '@/lib/utils';

const EVERY_MS = 30_000;

/** Home, restaurant lists, a restaurant's menu and the cart. Not checkout, order pages or a restaurant's staff pages. */
export const showsRunningOrder = (path: string) => path === '/' || /^\/(restaurants|menu|cart)(\/|$)/.test(path) || /^\/r\/[^/]+\/?$/.test(path);

/** Under the page header while the customer has a running order, so somebody who comes back to the shop finds it. */
export function RunningOrderBar() {
  const path = usePathname() ?? '/';
  const show = showsRunningOrder(path);
  const [order, setOrder] = useState<RunningOrder | null>(null);
  const running = useRef(false);
  running.current = !!order;

  useEffect(() => {
    if (!show) return;
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch('/api/customer/running-order', { cache: 'no-store' });
        if (!stopped && (r.ok || r.status === 401)) setOrder(r.ok ? (await r.json()).order : null);
      } catch { /* offline: keep what is shown */ }
    };
    void load();
    document.addEventListener('visibilitychange', load);
    const timer = setInterval(() => { if (running.current) void load(); }, EVERY_MS);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [show, path]);

  if (!show || !order) return null;
  const Icon = order.needsCode ? KeyRound : Bike;
  return (
    <section aria-label="Your running order" className="border-b border-primary/20 bg-primary/10">
      <div className="container flex flex-wrap items-center gap-x-3 py-1.5">
        <Link href={`/orders/${order.id}`} prefetch={false} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 tap-press">
          <Icon aria-hidden className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 text-sm leading-tight">
            <span className="block truncate font-semibold" translate="no">{order.restaurantName}</span>
            <span role="status" className="block text-muted-foreground">
              {order.needsCode ? 'Your rider needs the delivery code' : customerStatusLabel(order.status, order.fulfillmentType)}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center text-sm font-semibold text-primary">
            {order.needsCode ? 'See the code' : isUnpaid(order.status) ? 'Pay now' : 'Track order'}
            <ChevronRight aria-hidden className="size-4" />
          </span>
        </Link>
        {order.more && <Link href="/orders" prefetch={false} className="inline-flex min-h-11 items-center text-sm text-primary underline">All orders</Link>}
      </div>
    </section>
  );
}
