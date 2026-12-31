'use client';
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { call } from './api';
import { keptRestaurantId } from './draft';
import { Note } from './parts';
import { PhoneOrdersClient } from './phone-orders-client';
import { findRestaurants, type Restaurant } from './restaurants';

const SHOWN = 20;
const row = 'flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Phone orders for admin assistants: first the restaurant and branch, then the same screen a restaurant admin has. */
export function AssistantPhoneOrders() {
  const [all, setAll] = useState<Restaurant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [picked, setPicked] = useState<Restaurant | null>(null);
  /** The chosen branch, or '' when a kept order knows its own. */
  const [branchId, setBranchId] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    void call<{ restaurants: Restaurant[] }>('/api/admin/phone-orders/restaurants', { signal: stop.signal }).then((r) => {
      if (stop.signal.aborted) return;
      if (!r.ok) return setError(r.error);
      setAll(r.data.restaurants);
      const kept = r.data.restaurants.find((x) => x.id === keptRestaurantId());
      if (kept) { setPicked(kept); setBranchId(''); }
    });
    return () => stop.abort();
  }, [tries]);

  const branches = useMemo(
    () => (picked ? [...picked.branches].sort((a, b) => Number(b.id === branchId) - Number(a.id === branchId)) : []),
    [picked, branchId],
  );
  function pick(r: Restaurant) {
    setPicked(r);
    setBranchId(r.branches.length === 1 ? r.branches[0].id : null);
  }

  if (picked && branchId !== null) {
    return <PhoneOrdersClient key={picked.id} restaurantId={picked.id} branches={branches} channel={null} assistant={{ restaurantName: picked.name, onChange: () => { setPicked(null); setBranchId(null); } }} />;
  }
  if (error) {
    return (
      <Note tone="bad" role="alert" className="flex flex-wrap items-center justify-between gap-2">
        <span>The restaurants did not load. {error}</span>
        <Button type="button" variant="outline" className="h-11" onClick={() => { setError(null); setTries((n) => n + 1); }}>Try again</Button>
      </Note>
    );
  }
  if (!all) return <p role="status" className="py-12 text-center text-muted-foreground">Loading restaurants…</p>;

  if (picked) {
    return (
      <section aria-labelledby="po-branch" className="mx-auto max-w-xl space-y-3">
        <button type="button" autoFocus onClick={() => setPicked(null)} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline"><ChevronLeft className="size-4" aria-hidden /> All restaurants</button>
        <h2 id="po-branch" className="text-lg font-semibold">Which branch of {picked.name}?</h2>
        <ul className="space-y-2">
          {picked.branches.map((b) => (
            <li key={b.id}><button type="button" className={row} onClick={() => setBranchId(b.id)}><span className="min-w-0 break-words"><b translate="no">{b.name}</b><span className="block text-sm text-muted-foreground">{b.city}</span></span><ChevronRight className="size-5 shrink-0" aria-hidden /></button></li>
          ))}
        </ul>
      </section>
    );
  }

  return <RestaurantSearch all={all} title="Which restaurant is the order for?" onPick={pick} />;
}

/** The approved restaurants, for an admin assistant to choose from. */
export function RestaurantSearch({ all, title, onPick }: { all: Restaurant[]; title: string; onPick: (r: Restaurant) => void }) {
  const [query, setQuery] = useState('');
  const found = findRestaurants(all, query);
  return (
    <section aria-labelledby="po-restaurant" className="mx-auto max-w-xl space-y-3">
      <h2 id="po-restaurant" className="text-lg font-semibold">{title}</h2>
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (found.length === 1) onPick(found[0]); }} className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input autoFocus type="search" aria-label="Search restaurants by name, branch or city" placeholder="Name, branch or city" value={query} onChange={(e) => setQuery(e.target.value)} className="h-14 pl-11 text-lg" />
      </form>
      <p role="status" className="text-sm text-muted-foreground">
        {found.length > SHOWN ? `Showing ${SHOWN} of ${found.length}. Type to find the others.` : `${found.length} ${found.length === 1 ? 'restaurant' : 'restaurants'}`}
      </p>
      {found.length ? (
        <ul className="space-y-2">
          {found.slice(0, SHOWN).map((r) => (
            <li key={r.id}>
              <button type="button" className={row} onClick={() => onPick(r)}>
                <span className="min-w-0 break-words"><b translate="no">{r.name}</b><span className="block text-sm text-muted-foreground">{r.branches.length === 1 ? r.branches[0].city : `${r.branches.length} branches`}</span></span>
                <ChevronRight className="size-5 shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={Store} title="No restaurant found" description="Only approved restaurants with a branch are listed. Check the spelling." />}
    </section>
  );
}
