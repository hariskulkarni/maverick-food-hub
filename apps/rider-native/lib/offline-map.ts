/**
 * Save the map of the rider's area on the phone. OpenFreeMap's terms (19 December
 * 2026) allow this inside an app when the user starts it and each download is at most
 * 3,000 tiles and 50 MB, with MapLibre's own downloader. The rider starts it, on Wi-Fi only.
 */
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { OfflineManager } from '@maplibre/maplibre-react-native';
import type { LatLng } from './geo';
import { saveBounds, SAVE_ZOOMS, tileCount } from './map-core';
import { readCache, writeCache } from './training-cache';

export const MAP_HOST = 'https://tiles.openfreemap.org';
const MAX_TILES = 3000;
const MAX_BYTES = 50 * 1024 * 1024;
const CACHE_KEY = 'offline_map';

export interface SavedArea {
  packId: string;
  /** Tile address the area was downloaded from. */
  tiles: string[];
}

/** The current tile address, which changes with every map update. */
export async function liveTiles(): Promise<string[]> {
  const res = await fetch(`${MAP_HOST}/planet`);
  if (!res.ok) throw new Error(`Map tiles: ${res.status}`);
  return ((await res.json()) as { tiles: string[] }).tiles;
}

export async function savedArea(): Promise<(SavedArea & { savedAt: number }) | null> {
  const c = await readCache<SavedArea | null>(CACHE_KEY);
  return c?.data ? { ...c.data, savedAt: c.savedAt } : null;
}

const onWifi = (net: NetInfoState) => net.type === 'wifi' && !!net.isConnected && !net.details.isConnectionExpensive;

async function deletePacksExcept(keep: string | null): Promise<void> {
  for (const pack of await OfflineManager.getPacks()) {
    if (pack.id !== keep) await OfflineManager.deletePack(pack.id);
  }
}

export async function deleteSavedArea(): Promise<void> {
  writeCache(CACHE_KEY, null);
  await deletePacksExcept(null);
}

/** Only one download at a time, and it goes on when the rider leaves the screen. */
let running: Promise<void> | null = null;

export function saveArea(centre: LatLng, onPercent: (percent: number) => void): Promise<void> {
  running ??= download(centre, onPercent).finally(() => {
    running = null;
  });
  return running;
}

async function download(centre: LatLng, onPercent: (percent: number) => void): Promise<void> {
  if (!onWifi(await NetInfo.fetch())) throw new Error('Connect to Wi-Fi first. The map is not saved over mobile data.');
  const bounds = saveBounds(centre);
  if (tileCount(bounds, SAVE_ZOOMS.min, SAVE_ZOOMS.max) > MAX_TILES) throw new Error('This area is too large to save.');
  const tiles = await liveTiles();
  // Clear what a stopped download left behind. A finished area stays until the new one is ready.
  await deletePacksExcept((await savedArea())?.packId ?? null);

  let stopNet = () => {};
  try {
    const packId = await new Promise<string>((resolve, reject) => {
      OfflineManager.createPack(
        { mapStyle: `${MAP_HOST}/styles/liberty`, bounds, minZoom: SAVE_ZOOMS.min, maxZoom: SAVE_ZOOMS.max },
        (pack, status) => {
          onPercent(Math.round(status.percentage));
          if (status.completedResourceSize > MAX_BYTES) {
            OfflineManager.removeListener(pack.id);
            OfflineManager.deletePack(pack.id).catch(() => {});
            reject(new Error('This area is too large to save.'));
          } else if (status.state === 'complete') {
            resolve(pack.id);
          }
        },
        // The downloader tries again by itself after a network error.
        () => {}
      ).then((pack) => {
        stopNet = NetInfo.addEventListener((net) => {
          (onWifi(net) ? pack.resume() : pack.pause()).catch(() => {});
        });
      }, reject);
    });
    writeCache(CACHE_KEY, { packId, tiles } satisfies SavedArea);
    await deletePacksExcept(packId);
  } finally {
    stopNet();
  }
}
