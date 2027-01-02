/** A figure that runs to its new value when it changes. Only the tile draws again, not the page. */
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import { StatTile } from '@/components/ui';

const MS = 450;
export function CountTile({ value, show = String, ...tile }: Omit<ComponentProps<typeof StatTile>, 'value'> & { value: number; show?: (n: number) => string }) {
  const still = useReducedMotion();
  const [now, setNow] = useState(value);
  const shown = useRef(value);
  useEffect(() => {
    const from = shown.current;
    if (from === value) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(t: number) {
      const part = still ? 1 : Math.max(0, Math.min(1, (t - start) / MS));
      shown.current = part === 1 ? value : Math.round(from + (value - from) * (1 - (1 - part) ** 3));
      setNow(shown.current);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, still]);
  return <StatTile {...tile} value={show(now)} />;
}
