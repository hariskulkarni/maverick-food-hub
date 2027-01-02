import { useEffect, useRef } from 'react';

const WAIT_MS = 800;
/** For pop-ups that open by themselves under a moving thumb: a press counts only once the rider could have seen it. */
export function useTapGuard(id: string | null) {
  const since = useRef(0);
  useEffect(() => {
    since.current = Date.now();
  }, [id]);
  return (press: () => void) => {
    if (Date.now() - since.current >= WAIT_MS) press();
  };
}
