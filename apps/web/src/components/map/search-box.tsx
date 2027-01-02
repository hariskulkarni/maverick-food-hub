'use client';
/**
 * The one place search box: type or paste an address, a map link, a plus code or
 * coordinates. The server does the reading and searching (/api/geo/resolve).
 *
 * It searches on Enter, on the button and at once on paste. While typing it only
 * suggests places from our own search server, when there is one (lib/geo/suggest.ts):
 * the free search services do not allow type-ahead.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { googleMapsUrl, MAX_PASTE_LENGTH, type LatLng, type Place, type ResolveResult } from '@/lib/geo/place';
import { createSuggester, matchKnown } from '@/lib/geo/suggest';

export interface SearchBoxProps {
  onPick: (place: Place) => void;
  /** Called when the person clears the box. */
  onClear?: () => void;
  label?: string;
  placeholder?: string;
  /** Prefer results around here. Read when a search starts. */
  near?: () => LatLng | undefined;
  /** Shows a "Use my location" button; the screen does the locating. */
  onUseMyLocation?: () => void;
  locating?: boolean;
  /** For forms without a map: a link to check the chosen spot. */
  showMapLink?: boolean;
  /** Places this screen knows itself, such as its restaurants: listed first when the text is their name. */
  known?: Place[];
  /** Shows the first result of a search at once and keeps the list open. Only for screens that save nothing: a first guess must never become an address. */
  showFirst?: boolean;
  className?: string;
}

const NO_CONNECTION = 'We could not reach the search. Check your connection and try again.';

export function SearchBox({
  onPick,
  onClear,
  label = 'Find a place',
  placeholder = 'Type or paste an address, map link or coordinates',
  near,
  onUseMyLocation,
  locating = false,
  showMapLink = false,
  known = [],
  showFirst = false,
  className
}: SearchBoxProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [picked, setPicked] = useState<Place | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const request = useRef<AbortController | null>(null);
  /** The list holds suggestions for half-typed text, not the answer to a search. */
  const [suggesting, setSuggesting] = useState(false);
  const typedKnown = useRef<Place[]>([]);
  const [suggester] = useState(() => createSuggester((found) => {
    setPlaces([...typedKnown.current, ...found]);
    setActive(-1);
    setSuggesting(true);
  }));
  useEffect(() => () => { request.current?.abort(); suggester.cancel(); }, [suggester]);

  const open = places.length > 0;

  function reset() {
    request.current?.abort();
    suggester.cancel();
    setSuggesting(false);
    setLoading(false);
    setPlaces([]);
    setActive(-1);
    setMessage(null);
    setPicked(null);
  }

  function pick(place: Place) {
    setPlaces([]);
    setActive(-1);
    setText(place.label);
    setPicked(place);
    onPick(place);
  }

  async function search(value: string) {
    reset();
    if (!value.trim()) return;
    const ctrl = new AbortController();
    request.current = ctrl;
    setLoading(true);
    try {
      const res = await fetch('/api/geo/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value.slice(0, MAX_PASTE_LENGTH), near: near?.() }),
        signal: ctrl.signal
      });
      const data = (await res.json().catch(() => null)) as (ResolveResult & { error?: string }) | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok || !data) {
        setMessage(data?.error ?? NO_CONNECTION);
        return;
      }
      const mine = matchKnown(value, known);
      const all = [...mine, ...data.places];
      // "Not found" and "closest match" are about the map service, not about a place we know.
      setMessage(mine.length ? null : data.message);
      if (all.length === 1) pick(all[0]!);
      else {
        setPlaces(all);
        if (showFirst && all[0]) { setActive(0); onPick(all[0]); }
      }
    } catch {
      if (!ctrl.signal.aborted) setMessage(NO_CONNECTION);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    // The browser joins pasted lines without a space, which glues the parts of an address together.
    e.preventDefault();
    const { selectionStart, selectionEnd } = e.currentTarget;
    const pasted = e.clipboardData.getData('text').trim().replace(/\s*[\r\n]+\s*/g, ', ');
    const next = text.slice(0, selectionStart ?? text.length) + pasted + text.slice(selectionEnd ?? text.length);
    setText(next);
    void search(next);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault(); // never submits the form around it
      if (open && active >= 0) pick(places[active]!);
      else void search(text);
    } else if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i < 0 && step < 0 ? places.length - 1 : (i + step + places.length) % places.length));
    } else if (open && e.key === 'Escape') {
      e.stopPropagation(); // closes the list, not the dialog around it
      setPlaces([]);
      setActive(-1);
    }
  }

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
            aria-describedby={`${id}-status`}
            autoComplete="off"
            maxLength={MAX_PASTE_LENGTH}
            value={text}
            onChange={(e) => {
              reset();
              setText(e.target.value);
              typedKnown.current = matchKnown(e.target.value, known);
              if (typedKnown.current.length) { setPlaces(typedKnown.current); setSuggesting(true); }
              suggester.ask(e.target.value, near);
            }}
            onBlur={() => {
              // Suggestions must not open over the next field, or stay there.
              suggester.cancel();
              if (suggesting) { setPlaces([]); setActive(-1); }
            }}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            className="h-11 pl-9 pr-11"
          />
          {text && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => { reset(); setText(''); onClear?.(); inputRef.current?.focus(); }}
              className="absolute right-0 top-0 grid size-11 place-items-center text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Matching places"
            hidden={!open}
            className={`absolute inset-x-0 top-full z-[1100] mt-1 ${showFirst ? 'max-h-44' : 'max-h-72'} overflow-auto rounded-md border bg-popover py-1 text-sm shadow-lg`}
          >
            {places.map((p, i) => (
              <li
                key={`${p.lat},${p.lng},${i}`}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                className={`flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 hover:bg-accent ${i === active ? 'bg-accent' : ''}`}
              >
                <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 break-words">{p.label}</span>
              </li>
            ))}
          </ul>
        </div>
        <Button type="button" variant="secondary" className="h-11" disabled={loading || !text.trim()} onClick={() => void search(text)}>
          {loading && <Loader2 aria-hidden className="size-4 animate-spin" />} Search
        </Button>
        {onUseMyLocation && (
          <Button type="button" variant="outline" className="h-11" disabled={locating} onClick={onUseMyLocation}>
            {locating ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <LocateFixed aria-hidden className="size-4" />} Use my location
          </Button>
        )}
      </div>
      <p id={`${id}-status`} role="status" className="mt-1 text-xs text-muted-foreground empty:hidden">
        {loading ? 'Searching…' : [message, open && (suggesting
          ? `${places.length} ${places.length === 1 ? 'suggestion' : 'suggestions'}. Choose one, or press Enter to search.`
          : `${places.length} places found. Choose one.`)].filter(Boolean).join(' ')}
      </p>
      {showMapLink && picked && (
        <a href={googleMapsUrl(picked)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
          Check this spot in Google Maps <ExternalLink aria-hidden className="size-3" />
        </a>
      )}
      {/* The maps carry this credit themselves; a form without one has to show it. */}
      {showMapLink && <p className="mt-1 text-[11px] text-muted-foreground">Search data © OpenStreetMap contributors</p>}
    </div>
  );
}
