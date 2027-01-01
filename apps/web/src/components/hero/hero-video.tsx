'use client';

import { useEffect, useRef } from 'react';
import { PauseMotionButton } from '@/components/playback-buttons';
import { usePlayback } from '@/components/use-playback';

/**
 * Connection-aware hero video.
 *
 * The food photo beneath (in HeroStage) is the always-present visual, so this
 * component only ADDS the motion loop when it's cheap to do so. It mounts the
 * <video> only after deciding the client can afford it:
 *   • skips entirely on Save-Data, or slow effective connections (2g/3g),
 *   • skips when the user prefers reduced motion,
 *   • renders nothing during SSR / first paint (so the poster + photo paint
 *     instantly and the ~260 KB clip never blocks initial load).
 * On capable connections it mounts with preload="metadata" + poster, and it
 * stops while it is off screen.
 */
export function HeroVideo() {
  const box = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const playback = usePlayback(box);
  const { allowed } = playback;
  const play = allowed === true && playback.visible && playback.choice === null;

  useEffect(() => {
    if (play) video.current?.play().catch(() => {});
    else video.current?.pause();
  }, [play]);

  return (
    <>
    <div ref={box} className="absolute inset-0" aria-hidden>
      {allowed && (
        <video
          ref={video}
          className="absolute inset-0 size-full object-cover"
          muted
          loop
          playsInline
          preload="metadata"
          poster="/hero-poster.jpg"
          tabIndex={-1}
        >
          <source src="/hero.mp4" type="video/mp4" />
        </video>
      )}
    </div>
    {allowed && <PauseMotionButton playback={playback} place="right-3 top-3" />}
    </>
  );
}
