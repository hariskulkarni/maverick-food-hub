/**
 * The one base map behind every map screen: OpenFreeMap vector tiles, day or night, drawn inside Leaflet.
 * When they cannot be drawn (no WebGL, blocked, service down) OpenStreetMap picture tiles take over by themselves.
 *
 * No satellite and no CARTO: both need an account or key for commercial use.
 */
import L from 'leaflet';
import type { StyleSpecification } from 'maplibre-gl';

export type MapStyleId = 'day' | 'night';

const STYLE_URL: Record<MapStyleId, string> = {
  day: 'https://tiles.openfreemap.org/styles/liberty',
  night: 'https://tiles.openfreemap.org/styles/dark',
};
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const OFM = `<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> ${OSM}`;
const STORAGE_KEY = 'map:style';
const LOAD_LIMIT_MS = 15_000;
/** After it first drew, this many failed tiles mean the service has gone. */
const MAX_TILE_ERRORS = 12;

export function storedMapStyle(): MapStyleId {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'night' ? 'night' : 'day';
  } catch {
    return 'day';
  }
}

export function storeMapStyle(id: MapStyleId) {
  try { window.localStorage.setItem(STORAGE_KEY, id); } catch { /* private mode: the choice lasts for this visit */ }
}

/**
 * The free night style draws its roads almost black on black. These colours make the streets and their names readable. The day style has other layer names.
 * The rider app has the same table in lib/map-core.ts (tested).
 */
export const NIGHT_ROADS: Record<string, Record<string, unknown>> = {
  highway_path: { 'line-color': '#434b5c' },
  highway_minor: { 'line-color': '#4d566a', 'line-opacity': 1 },
  highway_major_casing: { 'line-color': '#262c38' },
  highway_major_inner: { 'line-color': '#76829b' },
  highway_major_subtle: { 'line-color': '#5b6579' },
  highway_motorway_casing: { 'line-color': '#262c38' },
  highway_motorway_inner: { 'line-color': '#98a4bd' },
  highway_motorway_subtle: { 'line-color': '#5b6579' },
  highway_name_other: { 'text-color': '#d3d9e4' },
  highway_name_motorway: { 'text-color': '#d3d9e4' },
};

/** Country and state lines are left out: free data does not draw India's borders the way Indian law asks. */
export function withoutBoundaries(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.filter((l) => !('source-layer' in l) || l['source-layer'] !== 'boundary') };
}

function hasWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(gl);
}

export function withReadableRoads(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.map((l) => (NIGHT_ROADS[l.id] ? ({ ...l, paint: { ...l.paint, ...NIGHT_ROADS[l.id] } } as typeof l) : l)) };
}

export interface Basemap { setStyle: (id: MapStyleId) => void }

/** Adds the base map to a new Leaflet map. It cleans up by itself when the map is removed. */
export function addBasemap(map: L.Map): Basemap {
  let layer: L.Layer | null = null;
  let turn = 0;
  let pictures = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (map.options.maxZoom === undefined) map.setMaxZoom(19);
  map.on('unload', () => { turn = -1; clearTimeout(timer); });

  const drop = () => {
    try { layer?.remove(); } catch { /* a layer that failed while starting has nothing to stop */ }
    layer = null;
  };
  const showPictures = () => {
    if (pictures || turn < 0) return;
    pictures = true;
    turn++;
    clearTimeout(timer);
    drop();
    layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: OSM, maxZoom: 19 }).addTo(map);
  };

  const setStyle = async (id: MapStyleId) => {
    if (pictures || turn < 0) return;
    const mine = ++turn;
    clearTimeout(timer);
    timer = setTimeout(() => { if (mine === turn) showPictures(); }, LOAD_LIMIT_MS);
    try {
      if (!hasWebGL()) throw new Error('no WebGL');
      const [{ maplibreGL }, style] = await Promise.all([
        import('./vector-layer'),
        fetch(STYLE_URL[id]).then((r) => (r.ok ? (r.json() as Promise<StyleSpecification>) : Promise.reject(new Error(`style ${r.status}`)))),
      ]);
      if (mine !== turn) return;
      drop();
      const vector = maplibreGL({ style: withoutBoundaries(withReadableRoads(style)), attributionControl: { customAttribution: OFM } });
      layer = vector.addTo(map);
      let loaded = false;
      let errors = 0;
      const gl = vector.getMaplibreMap();
      // The first tile is proof enough: a slow phone may need much longer to finish the whole view.
      gl.on('sourcedata', (e) => {
        if (loaded || !e.tile) return;
        loaded = true;
        if (mine === turn) clearTimeout(timer);
      });
      gl.on('error', () => { if (mine === turn && (!loaded || ++errors > MAX_TILE_ERRORS)) showPictures(); });
    } catch {
      if (mine === turn) showPictures();
    }
  };

  void setStyle(storedMapStyle());
  return { setStyle: (id) => void setStyle(id) };
}
