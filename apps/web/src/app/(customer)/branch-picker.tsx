'use client';
import { useEffect, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { MapPin } from 'lucide-react';
import type { BranchOption } from '@/server/customer-branch';
import { useCart } from './cart-context';

/** Shown only when a restaurant has two or more branches to order from. The choice is `?branch=` in the address. */
export function BranchPicker({ branches, current, forTable = false }: { branches: BranchOption[]; current: string; /** Booking a table leaves the cart alone. */ forTable?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const { lines, clear, hydrated } = useCart();
  const [busy, start] = useTransition();
  const cartBranch = lines.find((l) => l.branchId)?.branchId;
  const cartIsHere = lines.length > 0 && (!cartBranch || branches.some((b) => b.id === cartBranch));

  function show(id: string) {
    const query = new URLSearchParams(window.location.search);
    query.set('branch', id);
    start(() => router.replace(`${path}?${query}`, { scroll: false }));
  }

  // Opened from a link without a branch: stay with the one the cart is from.
  useEffect(() => {
    if (hydrated && cartIsHere && cartBranch && cartBranch !== current && !new URLSearchParams(window.location.search).has('branch')) show(cartBranch);
  }, [hydrated, cartIsHere, cartBranch, current]); // eslint-disable-line react-hooks/exhaustive-deps -- `show` is new on every render

  function change(id: string) {
    if (!forTable && cartIsHere && cartBranch !== id) {
      if (!window.confirm('Your cart has dishes from another branch. Empty it and change the branch?')) return;
      clear();
    }
    show(id);
  }

  return (
    <label className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-sm sm:flex-row sm:items-center sm:gap-3">
      <span className="flex shrink-0 items-center gap-1.5 font-medium">
        <MapPin className="size-4 text-primary" aria-hidden /> {forTable ? 'Table at branch' : 'Ordering from branch'}
      </span>
      <select
        value={current}
        disabled={busy}
        onChange={(e) => change(e.target.value)}
        className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm"
        translate="no"
      >
        {branches.map((b) => <option key={b.id} value={b.id}>{[b.name, b.line1, b.city].join(', ')}</option>)}
      </select>
    </label>
  );
}
