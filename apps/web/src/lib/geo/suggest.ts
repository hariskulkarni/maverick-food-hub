/** Suggestions while typing, from our own search server only (/api/geo/suggest). */
import type { LatLng, Place } from './place';

const WAIT_MS = 300;
/** The server said it has no search server of its own: do not ask again until the page is loaded anew. */
let off = false;

/** Three letters at least; links and bare coordinates are for the full search. */
const worthAsking = (text: string) => !text.includes('://') && (text.match(/[\p{L}\p{M}]/gu)?.length ?? 0) >= 3;

export function createSuggester(onPlaces: (places: Place[]) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;

  function cancel() {
    clearTimeout(timer);
    request?.abort();
  }

  async function load(q: string, near: LatLng | undefined) {
    const { signal } = (request = new AbortController());
    const params = new URLSearchParams({ q });
    if (near) {
      // About 1 km is enough to prefer nearby results, and gives nobody's door away.
      params.set('lat', near.lat.toFixed(2));
      params.set('lng', near.lng.toFixed(2));
    }
    try {
      const res = await fetch(`/api/geo/suggest?${params}`, { signal });
      if (!res.ok) return;
      const data = (await res.json()) as { enabled: boolean; places: Place[] };
      if (!data.enabled) off = true;
      else if (!signal.aborted) onPlaces(data.places);
    } catch {
      // Suggestions are an extra: Enter and paste still search, and say what is wrong.
    }
  }

  return {
    cancel,
    /** Asks once the typing pauses; any earlier question is dropped. */
    ask(text: string, near?: () => LatLng | undefined) {
      cancel();
      if (off || !worthAsking(text)) return;
      timer = setTimeout(() => { if (!off) void load(text.trim(), near?.()); }, WAIT_MS);
    }
  };
}
