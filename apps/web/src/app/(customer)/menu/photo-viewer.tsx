'use client';
/**
 * Dish photos in full size: swipe or arrow keys between dishes, tap or pinch to zoom.
 * Closes with X, Esc and the phone's back button.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { ImageWithFallback } from '@/components/image-with-fallback';

export interface DishPhoto { id: string; name: string; src: string }

const ZOOM = 2.5;
const ROUND = 'size-11 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

/** Opening adds one step to the browser history, so "back" closes the photo and stays on the menu. */
export function usePhotoViewer(): { open: boolean; opener: HTMLElement | null; show: (e: MouseEvent<HTMLElement>) => void; close: () => void } {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onBack = () => setOpen(false);
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [open]);
  const show = useCallback((e: MouseEvent<HTMLElement>) => {
    setOpener(e.currentTarget);
    window.history.pushState({ ...window.history.state, dishPhoto: true }, '');
    setOpen(true);
  }, []);
  const close = useCallback(() => window.history.back(), []);
  return { open, opener, show, close };
}

/** `opener`: the button that was tapped. Its small picture is shown until the large one has loaded, and it gets the focus back. */
export function PhotoViewer({ photos, startId, opener, onClose }: { photos: DishPhoto[]; startId: string; opener: HTMLElement | null; onClose: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, photos.findIndex((p) => p.id === startId)));
  // Where the photo was tapped (0 to 1 across and down); null = not zoomed.
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const rail = useRef<HTMLDivElement | null>(null);
  const start = useRef(index);

  const setRail = useCallback((el: HTMLDivElement | null) => {
    rail.current = el;
    if (el) el.scrollLeft = start.current * el.clientWidth;
  }, []);

  useLayoutEffect(() => {
    const box = rail.current?.children[index];
    if (!zoom || !box) return;
    box.scrollLeft = zoom.x * box.scrollWidth - box.clientWidth / 2;
    box.scrollTop = zoom.y * box.scrollHeight - box.clientHeight / 2;
  }, [zoom, index]);

  function go(to: number) {
    const el = rail.current;
    if (!el || to < 0 || to >= photos.length) return;
    setZoom(null);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: to * el.clientWidth, behavior: calm ? 'instant' : 'smooth' });
  }

  const preview = opener?.querySelector('img')?.currentSrc;
  const photo = photos[index];
  if (!photo) return null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="z-[70] bg-black/95 backdrop-blur-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={() => opener?.focus({ preventScroll: true })}
          className="fixed inset-0 z-[70] text-white outline-none"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            e.preventDefault();
            go(index + (e.key === 'ArrowRight' ? 1 : -1));
          }}
        >
          <div
            ref={setRail}
            className={`flex h-full snap-x snap-mandatory overscroll-contain no-scrollbar ${zoom ? 'overflow-hidden' : 'overflow-x-auto'}`}
            onScroll={(e) => {
              if (e.target !== e.currentTarget || zoom) return;
              setIndex(Math.min(photos.length - 1, Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)));
            }}
          >
            {photos.map((p, i) => (
              <div key={p.id} className={`relative h-full w-full shrink-0 snap-center snap-always no-scrollbar ${zoom && i === index ? 'overflow-auto' : 'overflow-hidden'}`}>
                {Math.abs(i - index) <= 1 && (
                  <>
                    <Loader2 aria-hidden className="absolute inset-0 m-auto size-8 animate-spin text-white/50" />
                    <button
                      type="button"
                      tabIndex={i === index ? 0 : -1}
                      aria-label={zoom ? 'Zoom out' : 'Zoom in'}
                      className={`relative block outline-none ${zoom ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
                      style={zoom && i === index ? { width: `${ZOOM * 100}%`, height: `${ZOOM * 100}%` } : { width: '100%', height: '100%' }}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        // A key press has no position: zoom into the middle.
                        setZoom(zoom ? null : e.detail === 0 ? { x: 0.5, y: 0.5 } : { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- already in the browser */}
                      {p.id === startId && preview && <img src={preview} alt="" className="absolute inset-0 h-full w-full object-contain" />}
                      <ImageWithFallback src={p.src} alt={p.name} fill loading="eager" sizes={zoom && i === index ? `${ZOOM * 100}vw` : '100vw'} className="object-contain" />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          <DialogPrimitive.Close aria-label="Close" className={`absolute right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] grid ${ROUND}`}>
            <X className="size-5" />
          </DialogPrimitive.Close>
          {photos.length > 1 && (
            <>
              <button type="button" aria-label="Previous photo" disabled={index === 0} onClick={() => go(index - 1)} className={`absolute left-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-30 md:grid ${ROUND}`}>
                <ChevronLeft className="size-6" />
              </button>
              <button type="button" aria-label="Next photo" disabled={index === photos.length - 1} onClick={() => go(index + 1)} className={`absolute right-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-30 md:grid ${ROUND}`}>
                <ChevronRight className="size-6" />
              </button>
            </>
          )}
          <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-10 text-center">
            <DialogTitle className="text-base" translate="no">{photo.name}</DialogTitle>
            {photos.length > 1 && <p className="mt-0.5 text-xs text-white/70">{index + 1} / {photos.length}</p>}
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
