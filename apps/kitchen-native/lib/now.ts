import { useEffect, useState } from 'react';

/** The time, drawn again every `everyMs`. */
export function useNow(everyMs = 5000) {
  const [now, set] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return now;
}
