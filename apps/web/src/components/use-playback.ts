'use client';

import { useEffect, useState, type RefObject } from 'react';

/**
 * When may videos and rotating banners run?
 * `allowed`: videos may load. null until known, then false for reduced motion, data saver or a slow connection.
 * `visible`: the element is on screen in the tab that is open.
 * `rotate`: banners may change by themselves: on screen, no reduced motion, and the visitor chose nothing.
 * `choice`: what the visitor pressed. 'play' is for the slide shown, so it ends when the slide changes.
 */
export interface Playback {
  allowed: boolean | null;
  visible: boolean;
  rotate: boolean;
  choice: 'play' | 'pause' | null;
  choose: (c: 'play' | 'pause' | null) => void;
  /** The banner changes slides by itself (unless reduced motion). */
  rotates: boolean;
}
export function usePlayback(ref: RefObject<Element | null>, index = 0, slidesChange = false): Playback {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [calm, setCalm] = useState(false);
  const [visible, setVisible] = useState(false);
  const [choice, choose] = useState<Playback['choice']>(null);
  useEffect(() => choose((c) => (c === 'play' ? null : c)), [index]);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const conn = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const check = () => {
      setCalm(motion.matches);
      setAllowed(!motion.matches && !conn?.saveData && !['slow-2g', '2g', '3g'].includes(conn?.effectiveType ?? ''));
    };
    check();
    motion.addEventListener('change', check);
    return () => motion.removeEventListener('change', check);
  }, []);

  useEffect(() => {
    let onScreen = false;
    const update = () => setVisible(onScreen && !document.hidden);
    const seen = new IntersectionObserver((e) => { onScreen = e[e.length - 1].isIntersecting; update(); });
    if (ref.current) seen.observe(ref.current);
    document.addEventListener('visibilitychange', update);
    return () => { seen.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, [ref]);

  const rotates = slidesChange && !calm;
  return { allowed, visible, rotate: rotates && visible && choice === null, choice, choose, rotates };
}

const PHONE = '(max-width: 767px), (pointer: coarse)';
/** Above this size a video waits for a tap on phones, and the upload box warns about it. */
export const BIG_VIDEO_BYTES = 5 * 1024 * 1024;

/** Only a file that says it is small may start by itself on a phone. */
export const startsByItself = (phone: boolean, bytes: number | null) => !phone || (bytes !== null && bytes > 0 && bytes <= BIG_VIDEO_BYTES);

/**
 * May this video run now, or must it wait for a tap? It waits with reduced motion, data saver or a slow
 * connection, and on a phone when the file is big. `file` is the address of a direct video file, which has a size to ask for.
 */
export function useVideoGate(playback: Playback, active: boolean, wanted: boolean, file?: string): { run: boolean; waits: boolean } {
  const { allowed, choice } = playback;
  const [light, setLight] = useState<boolean | null>(null);
  useEffect(() => {
    if (!allowed || !active || !wanted || light !== null) return;
    if (!file || !window.matchMedia(PHONE).matches) { setLight(true); return; }
    let on = true;
    fetch(file, { method: 'HEAD' })
      .then((r) => (r.ok ? Number(r.headers.get('content-length')) : null))
      .catch(() => null)
      .then((bytes) => { if (on) setLight(startsByItself(true, bytes)); });
    return () => { on = false; };
  }, [allowed, active, wanted, file, light]);

  const waits = choice !== 'play' && (!wanted || allowed === false || light === false);
  return { run: active && (choice === 'play' || (choice === null && allowed === true && light === true && wanted)), waits };
}

/** Which slides need their picture: the one shown, those seen before, and the next one once the page has loaded. */
export function useNearSlides(index: number, count: number): (i: number) => boolean {
  const [near, setNear] = useState<number[]>([]);
  useEffect(() => {
    const add = () => setNear((n) => [...new Set([...n, index, (index + 1) % count])]);
    if (document.readyState === 'complete') { add(); return; }
    window.addEventListener('load', add, { once: true });
    return () => window.removeEventListener('load', add);
  }, [index, count]);
  return (i) => i === index || near.includes(i);
}
