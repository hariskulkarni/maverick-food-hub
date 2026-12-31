/** The heavy half of the base map (about 1 MB). Only basemap.ts loads it, with import(), once a map is on screen. */
import 'maplibre-gl/dist/maplibre-gl.css';
export { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
