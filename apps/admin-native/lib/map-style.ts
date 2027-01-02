/** The free OpenFreeMap style, light or dark with the phone. No key and no account. Kept in memory until the app closes. */
import { useEffect, useState } from 'react';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { slimStyle } from './map-core';

const HOST = 'https://tiles.openfreemap.org';
const RETRY_MS = 10_000;
type Name = 'liberty' | 'dark';
const loaded: Partial<Record<Name, StyleSpecification>> = {};

/** Null until the style is there. `failed` after the first try that did not work; it keeps trying. */
export function useMapStyle(isDark: boolean): { style: StyleSpecification | null; failed: boolean } {
  const name: Name = isDark ? 'dark' : 'liberty';
  const [got, setGot] = useState<{ name: Name; style?: StyleSpecification; failed?: boolean }>(() => ({ name, style: loaded[name] }));
  useEffect(() => {
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        if (!loaded[name]) {
          const res = await fetch(`${HOST}/styles/${name}`);
          if (!res.ok) throw new Error(String(res.status));
          loaded[name] = slimStyle((await res.json()) as StyleSpecification);
        }
        if (live) setGot({ name, style: loaded[name] });
      } catch {
        if (!live) return;
        setGot({ name, failed: true });
        again = setTimeout(load, RETRY_MS);
      }
    };
    void load();
    return () => { live = false; clearTimeout(again); };
  }, [name]);
  return got.name === name ? { style: got.style ?? null, failed: !!got.failed } : { style: loaded[name] ?? null, failed: false };
}
