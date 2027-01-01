/**
 * The free OpenFreeMap style, by day or night. No key and no account. The last
 * loaded style is kept on the phone, so the map still opens without a signal.
 */
import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { isNight, slimStyle } from './map-core';
import { MAP_HOST, savedArea } from './offline-map';
import { readCache, writeCache } from './training-cache';

/** On a weak signal, use the saved style after this long. */
const STYLE_WAIT_MS = 4000;
const RETRY_MS = 15_000;

type StyleName = 'liberty' | 'dark';

const loaded: Partial<Record<StyleName, StyleSpecification>> = {};

async function download(name: StyleName): Promise<StyleSpecification> {
  const res = await fetch(`${MAP_HOST}/styles/${name}`);
  if (!res.ok) throw new Error(`Map style: ${res.status}`);
  const style = slimStyle((await res.json()) as StyleSpecification);
  loaded[name] = style;
  writeCache(`map_style_${name}`, style);
  return style;
}

async function loadStyle(name: StyleName): Promise<StyleSpecification | null> {
  if (loaded[name]) return loaded[name];
  const fresh = download(name);
  try {
    return await Promise.race([
      fresh,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), STYLE_WAIT_MS)),
    ]);
  } catch {
    // A day map at night is better than no map.
    const cached =
      (await readCache<StyleSpecification>(`map_style_${name}`)) ??
      (await readCache<StyleSpecification>(`map_style_${name === 'dark' ? 'liberty' : 'dark'}`));
    // Nothing saved: a slow answer is still an answer.
    if (!cached) return fresh.catch(() => null);
    // No signal: read the tiles the rider saved, whatever map update came after.
    return slimStyle(cached.data, (await savedArea())?.tiles);
  }
}

/** Null until a style is there: the first time, that needs a connection. */
export function useMapStyle(night?: boolean): StyleSpecification | null {
  // The app itself has no dark theme, so the map follows the time of day unless the rider chose.
  const [byClock] = useState(() => isNight(Date.now()));
  const name: StyleName = (night ?? byClock) ? 'dark' : 'liberty';
  const [style, setStyle] = useState<StyleSpecification | null>(null);

  useEffect(() => {
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      void loadStyle(name).then((s) => {
        if (!live) return;
        clearTimeout(again);
        if (s) setStyle(s);
        // A phone can be "connected" and still get no answer, so do not wait for a change of network.
        else again = setTimeout(load, RETRY_MS);
      });
    load();
    const stop = NetInfo.addEventListener((net) => {
      if (net.isConnected && !loaded[name]) load();
    });
    return () => {
      live = false;
      clearTimeout(again);
      stop();
    };
  }, [name]);

  return style;
}
