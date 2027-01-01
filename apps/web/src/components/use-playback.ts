'use client';

import { useEffect, useState, type RefObject } from 'react';

/**
 * When may videos and rotating banners run?
 * `allowed`: videos may load. null until known, then false for reduced motion, data saver or a slow connection.
 * `play`: allowed, and the element is on screen in the tab that is open.
 * `rotate`: banners may change by themselves: on screen, and no reduced motion.
 */
export function usePlayback(ref: RefObject<Element | null>): { allowed: boolean | null; play: boolean; rotate: boolean } {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [calm, setCalm] = useState(false);
  const [visible, setVisible] = useState(false);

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

  return { allowed, play: allowed === true && visible, rotate: !calm && visible };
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
