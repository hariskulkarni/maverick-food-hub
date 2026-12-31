'use client';
/** Zones out of a GeoJSON or KML file: read and checked here, shown on a map, then saved one by one through the normal zone route. */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { addBasemap } from '@/components/map/basemap';
import { zoneShape } from '@/components/map/zone-shape';
import { reportApiError } from '@/lib/api-error';
import { ringAreaKm2 } from '@/lib/geo/map-math';
import { MAX_ZONE_FILE_BYTES, readZoneFile, type FileZone, type ZoneFile } from '@/lib/geo/zone-file';
import type { ZoneRow } from './zone-form';

const areaKm2 = (z: FileZone) => (z.type === 'POLYGON' ? ringAreaKm2(z.polygon) : Math.PI * z.radiusKm ** 2);

export function ZoneImport({ restaurantId, branchId, branchPoint, zones, onSaved, onClose }: {
  restaurantId: string;
  branchId: string;
  branchPoint: { lat: number; lng: number } | null;
  /** The saved zones of this branch. */
  zones: ZoneRow[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [file, setFile] = useState<ZoneFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const elRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const picked = file?.zones.filter((z) => chosen.has(z.name)) ?? [];
  const hasMap = Boolean(file?.zones.length);

  async function read(f: File | undefined) {
    setFile(null);
    setError(null);
    if (!f) return;
    if (f.size > MAX_ZONE_FILE_BYTES) return setError('This file is larger than 1 MB. Export only the zones.');
    try {
      const next = readZoneFile(await f.text());
      const known = new Set(zones.map((z) => z.name));
      setFile(next);
      // A name we already have is probably the same zone again.
      setChosen(new Set(next.zones.map((z) => z.name).filter((n) => !known.has(n))));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This file could not be read.');
    }
  }

  useEffect(() => {
    if (!hasMap || !elRef.current) return;
    const map = L.map(elRef.current, { center: [16.3067, 80.4365], zoom: 12 });
    mapRef.current = map;
    addBasemap(map);
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
    return () => { map.remove(); mapRef.current = null; };
  }, [hasMap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !file) return;
    const layer = L.featureGroup().addTo(map);
    for (const z of zones) zoneShape(z, { color: '#6b7280', weight: 2, dashArray: '6 6', fillOpacity: 0.04, interactive: false })?.addTo(layer);
    for (const z of file.zones) {
      const on = chosen.has(z.name);
      zoneShape(z, { color: '#f97316', weight: 3, opacity: on ? 1 : 0.35, fillOpacity: on ? 0.18 : 0, interactive: false })?.addTo(layer);
    }
    if (branchPoint) L.circleMarker([branchPoint.lat, branchPoint.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1, interactive: false }).addTo(layer);
    return () => { layer.remove(); };
  }, [file, chosen, zones, branchPoint]);

  // Everything in view, the branch too: a file from another town shows at once.
  useEffect(() => {
    if (!file?.zones.length || !mapRef.current) return;
    const bounds = L.latLngBounds(branchPoint ? [[branchPoint.lat, branchPoint.lng]] : []);
    for (const z of file.zones) {
      if (z.type === 'POLYGON') z.polygon.forEach(([lng, lat]) => bounds.extend([lat, lng]));
      else bounds.extend(L.latLng(z.centerLat, z.centerLng).toBounds(z.radiusKm * 2000));
    }
    mapRef.current.fitBounds(bounds, { padding: [24, 24] });
    // Only for a new file: the branch object is new on every draw of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  async function save() {
    setBusy(true);
    const saved = new Set<string>();
    try {
      for (const z of picked) {
        const res = await fetch(`/api/admin/delivery-zones?restaurantId=${encodeURIComponent(restaurantId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Switched off: the first active zone of a branch replaces its simple delivery fee.
          body: JSON.stringify({ ...z, branchId, isActive: false }),
        });
        if (!res.ok) { await reportApiError(res, `Could not save “${z.name}”`); break; }
        saved.add(z.name);
      }
    } catch {
      toast.error('No answer. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
    if (saved.size) {
      toast.success(saved.size === 1 ? '1 zone imported, switched off' : `${saved.size} zones imported, switched off`);
      onSaved();
    }
    if (saved.size === picked.length) return onClose();
    // What is left can be tried again without saving anything twice.
    setFile((f) => f && { ...f, zones: f.zones.filter((z) => !saved.has(z.name)) });
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-1.5">
        <label htmlFor="zone-file" className="font-medium">GeoJSON or KML file, up to 1 MB</label>
        <input
          id="zone-file" type="file" accept=".geojson,.json,.kml" disabled={busy}
          onChange={(e) => void read(e.target.files?.[0])}
          className="block min-h-11 w-full rounded-md border p-2 text-sm"
        />
        <p className="text-xs text-muted-foreground">From Google My Maps, export the map as KML, not KMZ. Nothing is saved until you press Import.</p>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {file && file.problems.length > 0 && (
        <div role="status" className="rounded-md border border-warning/40 bg-warning/10 p-3">
          <p className="font-medium">Left out</p>
          <ul className="list-disc pl-5">{file.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {file && hasMap && (
        <>
          <div ref={elRef} className="isolate h-[300px] w-full overflow-hidden rounded-lg border" />
          <p className="text-xs text-muted-foreground">Orange: from the file. Grey dashes: the zones you have now.</p>
          <fieldset disabled={busy}>
            <legend className="font-medium">Zones to import</legend>
            <ul className="divide-y">
              {file.zones.map((z) => (
                <li key={z.name}>
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox" className="size-5 shrink-0" checked={chosen.has(z.name)}
                      onChange={(e) => {
                        const next = new Set(chosen);
                        if (e.target.checked) next.add(z.name); else next.delete(z.name);
                        setChosen(next);
                      }}
                    />
                    <span className="min-w-0 flex-1 break-words">{z.name}{zones.some((x) => x.name === z.name) && <span className="text-muted-foreground"> · you already have a zone with this name</span>}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{areaKm2(z).toFixed(2)} km²</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <p>Imported zones start switched off, with the branch base delivery fee. Open each one, check the fees, then turn on Active.</p>
          <div className="flex justify-end">
            <Button type="button" className="h-11" disabled={busy || picked.length === 0} onClick={() => void save()}>
              {busy ? 'Importing…' : `Import (${picked.length})`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
