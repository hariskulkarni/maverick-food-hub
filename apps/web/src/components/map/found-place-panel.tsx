'use client';
/** What a live map shows for a picked place or a waiting order: who gets there soonest, and ways to copy, share or open it. */
import { useEffect, useState } from 'react';
import { Copy, ExternalLink, Navigation, PersonStanding, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { fetchLeg, type Leg } from '@/lib/geo/fetch-leg';
import { byTravelTime, kmText } from '@/lib/geo/map-math';
import { googleDirectionsUrl, googleMapsUrl, googleStreetViewUrl, type Place } from '@/lib/geo/place';
import { nearestRiders, type FleetRider } from '@/lib/live-fleet';

export function FoundPlacePanel({ place, riders, onSelectRider, freeOnly = false, emptyText, action }: {
  place: Place;
  riders: FleetRider[];
  onSelectRider: (riderId: string) => void;
  /** Only riders without an order. */
  freeOnly?: boolean;
  /** Said when no rider fits. */
  emptyText?: string;
  /** What to do for an order that waits for a rider. */
  action?: React.ReactNode;
}) {
  // Shown when the browser refuses clipboard access, so the text can be copied by hand.
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [legs, setLegs] = useState<Record<string, Leg>>({});
  const shortlist = nearestRiders(freeOnly ? riders.filter((r) => !r.activeOrders) : riders, place);
  const nearest = byTravelTime(shortlist.map(({ rider, km }) => {
    const leg = legs[rider.riderId];
    return { rider, km: leg?.km ?? km, min: leg?.min, estimate: leg?.estimate };
  }));
  const coordinates = `${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}`;
  // Asked once per place and set of riders: positions change every few seconds, the order rarely does.
  const ids = shortlist.map((r) => r.rider.riderId).sort().join();

  useEffect(() => {
    let stopped = false;
    setLegs({});
    void Promise.all(shortlist.map(async ({ rider }) => [rider.riderId, await fetchLeg(rider, place)] as const))
      .then((rows) => { if (!stopped) setLegs(Object.fromEntries(rows)); });
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.lat, place.lng, ids]);

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setManualCopy(null);
      toast.success(done);
    } catch {
      setManualCopy(text);
    }
  }

  async function share() {
    if (!navigator.share) return copy(googleMapsUrl(place), 'Maps link copied');
    try {
      await navigator.share({ title: place.label, url: googleMapsUrl(place) });
    } catch { /* closed without sharing */ }
  }

  return (
    <section aria-label="Found place" className="space-y-3 rounded-xl border bg-card p-3 text-sm">
      <div>
        <div className="font-medium break-words">{place.label}</div>
        <div className="font-mono text-xs text-muted-foreground">{coordinates}</div>
      </div>
      {action}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={() => void copy(coordinates, 'Coordinates copied')}>
          <Copy aria-hidden className="size-4" /> Copy coordinates
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => void share()}>
          <Share2 aria-hidden className="size-4" /> Share location
        </Button>
        <Button asChild variant="outline" className="h-11">
          <a href={googleMapsUrl(place)} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="size-4" /> Open in Google Maps</a>
        </Button>
        <Button asChild variant="outline" className="h-11">
          <a href={googleStreetViewUrl(place)} target="_blank" rel="noreferrer"><PersonStanding aria-hidden className="size-4" /> Open Street View</a>
        </Button>
        <Button asChild variant="outline" className="h-11">
          <a href={googleDirectionsUrl(place)} target="_blank" rel="noreferrer"><Navigation aria-hidden className="size-4" /> Directions</a>
        </Button>
      </div>
      {manualCopy && <p role="status" className="text-xs">Copy this yourself: <span className="select-all break-all font-mono">{manualCopy}</span></p>}
      <div>
        <h3 className="text-xs font-medium text-muted-foreground">{freeOnly ? 'Nearest free riders on this map' : 'Nearest riders to here'}</h3>
        {nearest.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">{emptyText ?? `${freeOnly ? 'No free rider' : 'No online rider'} with a live location right now.`}</p>
        ) : (
          <ol className="mt-1 divide-y">
            {nearest.map(({ rider, km, min, estimate }) => (
              <li key={rider.riderId}>
                <button type="button" onClick={() => onSelectRider(rider.riderId)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left hover:text-primary">
                  <span className="min-w-0 truncate">{rider.name ?? 'Rider'}{!freeOnly && <span className="text-xs text-muted-foreground"> · {rider.activeOrders ? 'on an order' : 'available'}</span>}</span>
                  <span className="shrink-0 text-right tabular-nums text-muted-foreground">
                    {min != null && <>{Math.max(1, Math.round(min))} min{estimate && ' (estimate)'} · </>}{kmText(km)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
