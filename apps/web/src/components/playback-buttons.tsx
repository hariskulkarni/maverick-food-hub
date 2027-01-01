'use client';

import { Pause, Play } from 'lucide-react';
import type { Playback } from './use-playback';

/** Over the picture of a video that waits for a tap. Above slide links and captions. */
export function PlayVideoButton({ playback }: { playback: Playback }) {
  return (
    <button
      type="button"
      onClick={() => playback.choose('play')}
      aria-label="Play video"
      className="absolute left-1/2 top-1/2 z-30 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white ring-2 ring-white/80 focus-visible:outline-none focus-visible:ring-4"
    >
      <Play className="ml-0.5 size-6 fill-current" aria-hidden="true" />
    </button>
  );
}

/** Stops everything that moves by itself in the banner, and starts it again. */
export function PauseMotionButton({ playback, place = 'bottom-2 right-2' }: { playback: Playback; place?: string }) {
  const paused = playback.choice === 'pause';
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      onClick={() => playback.choose(paused ? null : 'pause')}
      aria-label={paused ? 'Play banner' : 'Pause banner'}
      className={`absolute ${place} z-30 grid size-9 place-items-center rounded-full bg-black/45 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white`}
    >
      <Icon className="size-4 fill-current" aria-hidden="true" />
    </button>
  );
}
