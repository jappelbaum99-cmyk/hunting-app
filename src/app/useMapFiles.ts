
import { base64ToBytes, bytesToBase64, MAP_FILE_KIND, mapFileName, parseMapFile, pickRecords, type MapFile } from '@/lib/mapFile';
import { shareJsonFile, STANDS_FILE_KIND, type StandsFile } from '@/field/fieldData';
import { newRecordFields, useHubData } from '@/data/HubDataProvider';
import { loadImageBytes, saveImage } from '@/data/images';
import { pinTypeInfo } from '@/lib/featureTypes';
import { boundsOf, placeName, pointsToPolygon, propertyContaining } from '@/lib/geo';
import { importGeoFile } from '@/lib/importGeo';
import { type MapViewHandle } from '@/map/MapView';
import type { AreaGeometry, MapMarker, MarkerType, Selection } from '@/types/models';
import { nextName } from '@/app/mode';
import type { Dispatch, RefObject, SetStateAction } from 'react';

// At most this many boundaries come in from one KML/GPX file.
const MAX_IMPORTED_SHAPES = 50;
// Waypoints named like a stand come in as stands.
const STAND_NAME = /\b(stand|blind|tree ?stand|ladder|box)\b/i;

function combinedBounds(geometries: AreaGeometry[]): AreaGeometry {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const g of geometries) {
    const [gw, gs, ge, gn] = boundsOf(g);
    w = Math.min(w, gw);
    s = Math.min(s, gs);
    e = Math.max(e, ge);
    n = Math.max(n, gn);
  }
  return pointsToPolygon([
    [w, s],
    [e, s],
    [e, n],
    [w, n],
  ]);
}

export interface UseMapFilesInput {
  hub: ReturnType<typeof useHubData>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  mapRef: RefObject<MapViewHandle | null>;
  isStandMarker: (m: MapMarker) => boolean;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
}

// Map files: sending a property (or the whole map) to another hub and bringing
// one in, sending stands to a phone, and importing KML/GPX boundaries and waypoints.
export function useMapFiles(input: UseMapFilesInput) {
  const { hub, setNotice, mapRef, isStandMarker, setSelection } = input;
  // Saves one property (or the whole map, when propertyId is null) as a file to send to someone else's hub.
  const exportMap = async (propertyId: string | null) => {
    if (!hub.allData) return;
    try {
      const records = pickRecords(hub.allData, propertyId);
      const title = propertyId ? (records.properties[0]?.name ?? 'Property') : 'Whole map';
      const images: Record<string, string> = {};
      let missing = 0;
      for (const o of records.overlays) {
        if (o.deletedAt) continue;
        const bytes = await loadImageBytes(o.fileName);
        if (bytes) images[o.fileName] = bytesToBase64(bytes);
        else missing += 1;
      }
      const usedTypes = new Set(records.areas.map((a) => a.type));
      const file: MapFile = {
        kind: MAP_FILE_KIND,
        version: 1,
        exportedAt: new Date().toISOString(),
        title,
        records,
        customAreaTypes: hub.settings.customAreaTypes.filter((t) => usedTypes.has(t.id)),
        customPinTypes: hub.settings.customPinTypes.filter((t) => records.markers.some((m) => m.type === t.id)),
        images,
      };
      const name = mapFileName(title);
      await shareJsonFile(name, file);
      const count = <T extends { deletedAt: string | null }>(list: T[], word: string) => {
        const n = list.filter((r) => !r.deletedAt).length;
        return `${n} ${word}${n === 1 ? '' : 's'}`;
      };
      const imageCount = Object.keys(images).length;
      setNotice(
        `Saved "${name}" (${count(records.markers, 'pin')}, ${count(records.areas, 'area')}, ${count(records.reports, 'hunt')}, ${imageCount} map image${imageCount === 1 ? '' : 's'}).` +
          (missing ? ` ${missing} map image file${missing === 1 ? ' was' : 's were'} missing and left out.` : '') +
          ' Send it by email, text or a USB stick; they open it with Import a map file.',
      );
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return;
      setNotice(`Could not save the map file: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // Brings in a map file saved by another hub (or this one).
  const importMap = async (file: File) => {
    try {
      const parsed = parseMapFile(await file.text());
      for (const [name, base64] of Object.entries(parsed.images)) {
        await saveImage(name, new Blob([new Uint8Array(base64ToBytes(base64))]));
      }
      const { added, updated } = hub.mergeRecords(parsed.records, parsed.customAreaTypes, parsed.customPinTypes);
      setNotice(
        added + updated === 0
          ? `Nothing new in "${parsed.title}". This map already has all of it.`
          : `Brought in "${parsed.title}": ${added} new and ${updated} updated items.`,
      );
      const shown = parsed.records.properties.filter((p) => !p.deletedAt);
      if (shown.length) mapRef.current?.fitTo(combinedBounds(shown.map((p) => p.boundary)));
    } catch (error) {
      setNotice(`Could not import ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const sendStandsToPhone = () => {
    const stands = hub.markers.filter(isStandMarker).map((m) => ({
      id: m.id,
      name: m.name,
      lat: m.lat,
      lng: m.lng,
      goodWinds: m.goodWinds,
      place: placeName(hub.properties, hub.sections, [m.lng, m.lat]),
    }));
    const file: StandsFile = { kind: STANDS_FILE_KIND, version: 1, exportedAt: new Date().toISOString(), stands };
    void shareJsonFile('fenceline-stands.json', file).then(() =>
      setNotice(`Saved fenceline-stands.json with ${stands.length} stands. Get it onto the phone (email or iCloud Drive), then load it on the phone's Send tab.`),
    );
  };

  const handleImport = async (file: File) => {
    try {
      const result = await importGeoFile(file);
      const shapes = result.shapes.slice(0, MAX_IMPORTED_SHAPES);
      if (shapes.length === 0 && result.points.length === 0) {
        setNotice(`No property shapes or waypoints found in ${file.name}.`);
        return;
      }
      const imported = shapes.map((shape) => ({
        ...newRecordFields(),
        name: shape.name ?? nextName('Property', hub.properties),
        owner: shape.owner,
        source: 'imported' as const,
        boundary: shape.geometry,
        notes: null,
      }));
      imported.forEach(hub.saveProperty);
      const allProperties = [...hub.properties, ...imported];
      for (const point of result.points) {
        const type: MarkerType = point.name && STAND_NAME.test(point.name) ? 'stand' : 'other';
        hub.saveMarker({
          ...newRecordFields(),
          propertyId: propertyContaining(allProperties, point.position)?.id ?? null,
          type,
          name: point.name ?? nextName(pinTypeInfo(type).label, hub.markers),
          lng: point.position[0],
          lat: point.position[1],
          notes: null,
          goodWinds: [],
        });
      }

      const skipped = result.shapes.length - shapes.length;
      setNotice(
        `Imported ${shapes.length} boundar${shapes.length === 1 ? 'y' : 'ies'} and ${result.points.length} pin${result.points.length === 1 ? '' : 's'}` +
          (skipped > 0 ? ` (skipped ${skipped} extra shapes).` : '.'),
      );
      if (imported[0]) {
        setSelection({ kind: 'property', id: imported[0].id });
        mapRef.current?.fitTo(combinedBounds(imported.map((p) => p.boundary)));
      } else if (result.points[0]) {
        mapRef.current?.flyTo(result.points[0].position[0], result.points[0].position[1]);
      }
    } catch (error) {
      setNotice(`Could not import ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return { exportMap, importMap, sendStandsToPhone, handleImport };
}
