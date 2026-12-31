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
  try {
    return await Promise.race([
      download(name),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), STYLE_WAIT_MS)),
    ]);
  } catch {
    const cached = await readCache<StyleSpecification>(`map_style_${name}`);
    if (!cached) return null;
    // No signal: read the tiles the rider saved, whatever map update came after.
    return slimStyle(cached.data, (await savedArea())?.tiles);
  }
}

/** Null until a style is there: the first time, that needs a connection. */
export function useMapStyle(): StyleSpecification | null {
  // The app itself has no dark theme, so the map follows the time of day.
  const [name] = useState<StyleName>(() => (isNight(Date.now()) ? 'dark' : 'liberty'));
  const [style, setStyle] = useState<StyleSpecification | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      void loadStyle(name).then((s) => {
        if (live && s) setStyle(s);
      });
    load();
    const stop = NetInfo.addEventListener((net) => {
      if (net.isConnected && !loaded[name]) load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [name]);

  return style;
}
