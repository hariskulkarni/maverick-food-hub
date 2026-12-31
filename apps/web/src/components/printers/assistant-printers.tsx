'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { call } from '@/components/phone-orders/api';
import { RestaurantSearch } from '@/components/phone-orders/assistant-client';
import { Note } from '@/components/phone-orders/parts';
import type { Restaurant } from '@/components/phone-orders/restaurants';
import { PrintersClient } from './printers-client';

/** Printers for admin assistants: first the restaurant, then the screen a restaurant admin has. */
export function AssistantPrinters() {
  const [all, setAll] = useState<Restaurant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [picked, setPicked] = useState<Restaurant | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    void call<{ restaurants: Restaurant[] }>('/api/admin/phone-orders/restaurants', { signal: stop.signal }).then((r) => {
      if (stop.signal.aborted) return;
      if (r.ok) setAll(r.data.restaurants); else setError(r.error);
    });
    return () => stop.abort();
  }, [tries]);

  if (picked) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setPicked(null)} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline"><ChevronLeft className="size-4" aria-hidden /> All restaurants</button>
        <h2 className="text-lg font-semibold" translate="no">{picked.name}</h2>
        <PrintersClient key={picked.id} restaurantId={picked.id} />
      </div>
    );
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
  return <RestaurantSearch all={all} title="Whose printers do you want to set up?" onPick={setPicked} />;
}
