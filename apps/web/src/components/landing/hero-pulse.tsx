'use client';

import * as React from 'react';
import { Counter } from '@/components/landing/counter';

/**
 * HeroPulse — the moving line under the hero: a word-cycler that flips through dishes, and a
 * count-up of the restaurants that are listed. Honours prefers-reduced-motion, and the fixed
 * row height means the cycling text causes no layout shift.
 */

const DISHES = ['biryani', 'pizza', 'rolls', 'thali', 'dosa', 'momos', 'burgers'] as const;

function WordCycler() {
  const [i, setI] = React.useState(0);
  const reduced = React.useRef(false);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    if (reduced.current) return;
    const id = window.setInterval(() => {
      setI((n) => (n + 1) % DISHES.length);
    }, 1900);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className="inline-flex items-baseline">
      {/* Reserve the width of the longest word so nothing shifts. */}
      <span className="relative inline-grid text-left align-baseline">
        <span aria-hidden className="invisible font-semibold">biryani</span>
        {DISHES.map((d, idx) => (
          <span
            key={d}
            aria-hidden={idx !== i}
            className={
              'col-start-1 row-start-1 font-semibold text-gradient-brand transition-all duration-500 ease-out ' +
              (idx === i
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 -translate-y-1 pointer-events-none')
            }
          >
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

export function HeroPulse({
  restaurants
}: {
  restaurants: number;
}) {
  if (restaurants === 0) return null;
  return (
    <div className="mt-12 flex justify-center reveal" aria-label="Restaurants on Flavrly">
      <div className="hero-pulse-card group inline-flex max-w-full flex-wrap items-center justify-center gap-x-5 gap-y-3 rounded-full border bg-card/70 px-5 py-3 backdrop-blur-md sm:gap-x-7">
        {/* Live word-cycler */}
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <span className="relative inline-flex size-2.5">
            <span className="absolute inset-0 rounded-full bg-success pulse-soft" />
            <span className="size-2.5 rounded-full bg-success" />
          </span>
          <span className="hidden sm:inline">Craving</span>
          <WordCycler />
          <span className="text-foreground/80">?</span>
        </span>

        <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />

        {/* Count-up: live restaurants */}
        <span className="inline-flex items-baseline gap-1.5 text-sm text-muted-foreground">
          <Counter
            target={restaurants}
            className="font-tabular-nums text-base font-semibold text-foreground"
          />
          {restaurants === 1 ? 'kitchen listed' : 'kitchens listed'}
        </span>
      </div>
    </div>
  );
}
