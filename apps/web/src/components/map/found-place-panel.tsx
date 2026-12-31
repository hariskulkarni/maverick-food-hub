'use client';
/** What a live map shows for a searched place: who is nearest, and ways to copy, share or open it. */
import { useState } from 'react';
import { Copy, ExternalLink, Navigation, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { googleDirectionsUrl, googleMapsUrl, type Place } from '@/lib/geo/place';
import { nearestRiders, type FleetRider } from '@/lib/live-fleet';

export function FoundPlacePanel({ place, riders, onSelectRider }: {
  place: Place;
  riders: FleetRider[];
  onSelectRider: (riderId: string) => void;
}) {
  // Shown when the browser refuses clipboard access, so the text can be copied by hand.
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const nearest = nearestRiders(riders, place);
  const coordinates = `${place.lat.toFixed(6)}, ${place.lng.toFixed(6)}`;

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setManualCopy(null);
      toast.success(done);
    } catch {
      setManualCopy(text);
    }
  }

  return (
    <section aria-label="Found place" className="space-y-3 rounded-xl border bg-card p-3 text-sm">
      <div>
        <div className="font-medium break-words">{place.label}</div>
        <div className="font-mono text-xs text-muted-foreground">{coordinates}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={() => void copy(coordinates, 'Coordinates copied')}>
          <Copy aria-hidden className="size-4" /> Copy coordinates
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => void copy(googleMapsUrl(place), 'Maps link copied')}>
          <Share2 aria-hidden className="size-4" /> Copy maps link
        </Button>
        <Button asChild variant="outline" className="h-11">
          <a href={googleMapsUrl(place)} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="size-4" /> Open in Google Maps</a>
        </Button>
        <Button asChild variant="outline" className="h-11">
          <a href={googleDirectionsUrl(place)} target="_blank" rel="noreferrer"><Navigation aria-hidden className="size-4" /> Directions</a>
        </Button>
      </div>
      {manualCopy && <p role="status" className="text-xs">Copy this yourself: <span className="select-all break-all font-mono">{manualCopy}</span></p>}
      <div>
        <h3 className="text-xs font-medium text-muted-foreground">Nearest riders (straight line)</h3>
        {nearest.length === 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">No online rider with a live location right now.</p>
        ) : (
          <ol className="mt-1 divide-y">
            {nearest.map(({ rider, km }) => (
              <li key={rider.riderId}>
                <button type="button" onClick={() => onSelectRider(rider.riderId)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left hover:text-primary">
                  <span className="truncate">{rider.name ?? 'Rider'}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
