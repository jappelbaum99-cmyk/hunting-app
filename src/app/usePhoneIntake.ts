import { useEffect } from 'react';

import { PHONE_FILE_KIND, type PhoneFile } from '@/field/fieldData';
import { newRecordFields, useHubData } from '@/data/HubDataProvider';
import { placeNotes } from '@/lib/actionBoard';
import { pinTypeInfo } from '@/lib/featureTypes';
import { pointsToPolygon, propertyContaining } from '@/lib/geo';
import { lineBounds, metersBetween, unpackPoints } from '@/lib/trails';
import { huntPosition, reportWeather, withMeasured } from '@/lib/reports';
import { areaTypeInfo } from '@/lib/styles';
import type { StationInfo } from '@/lib/station';
import { measuredDuring, nearStation } from '@/lib/stationCompare';
import { weatherFor } from '@/lib/weather';
import { type MapViewHandle } from '@/map/MapView';
import type { ActionItem, FieldNote, FieldPin, FieldTrack, HuntReport, MapArea, MapTrail, MapMarker, Selection } from '@/types/models';
import { nextName } from '@/app/mode';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { forecastLocation } from '@/app/standPicks';

export interface UsePhoneIntakeInput {
  hub: ReturnType<typeof useHubData>;
  // The family's weather station, if this hub reads one.
  station: StationInfo | null | undefined;
  setWeatherStatus: Dispatch<SetStateAction<Record<string, string>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  mapRef: RefObject<MapViewHandle | null>;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  zoomTo: (target: Selection) => void;
  // Saves a board card the way the Action Board does (a scheduled card marked
  // done starts the schedule's next cycle).
  changeCard?: (card: ActionItem) => void;
}

// What comes in from the phones, by file or from camp: hunts (with their weather
// looked up), pins, walks, notes and soil samples.
// What the station measured through a hunt, or null: none connected, too far
// away, or no readings from then. The hunt keeps its internet weather either way.
async function stationDuring(station: StationInfo | null | undefined, lng: number, lat: number, start: number, end: number) {
  if (!window.hub || !station || !nearStation(station, lng, lat)) return null;
  try {
    // A hunt just finished may be newer than the last save.
    if (Date.now() - end < 2 * 3600_000) await window.hub.tempestSync().catch(() => undefined);
    return measuredDuring(await window.hub.tempestHistory(start - 5 * 3600_000, end), start, end);
  } catch {
    return null;
  }
}

export function usePhoneIntake(input: UsePhoneIntakeInput) {
  const { hub, setWeatherStatus, setNotice, mapRef, setSelection, zoomTo } = input;
  // Where a report's weather is looked up: its stand or new spot, else the first property.
  const reportLocation = (report: HuntReport): [number, number] => huntPosition(report, hub.markers) ?? forecastLocation(null, hub.properties, hub.markers);

  const fillWeather = async (report: HuntReport) => {
    setWeatherStatus((s) => ({ ...s, [report.id]: 'loading' }));
    try {
      const [lng, lat] = reportLocation(report);
      const start = Date.parse(report.start);
      const [{ hour, pressure }, measured] = await Promise.all([weatherFor(lat, lng, start), stationDuring(input.station, lng, lat, start, report.end ? Date.parse(report.end) : start)]);
      const found = reportWeather(hour, pressure);
      // Merge into the latest copy, so edits made while waiting aren't lost.
      hub.patchReport(report.id, { weather: measured ? withMeasured(found, input.station!.name, measured) : found });
      setWeatherStatus((s) => ({ ...s, [report.id]: 'idle' }));
    } catch (error) {
      setWeatherStatus((s) => ({
        ...s,
        [report.id]: `Couldn't get the weather (${error instanceof Error ? error.message : String(error)}). It needs internet, and only goes back about 3 months.`,
      }));
    }
  };

  // Brings in hunts and pins from phones, by file or from camp. What the hub
  // added to them (weather, and whether a pin was added to the map) is kept.
  const bringInFromPhones = (incomingReports: HuntReport[], incomingPins: FieldPin[], incomingTracks: FieldTrack[] = [], incomingNotes: FieldNote[] = []) => {
    const all = hub.allData;
    // Notes become board cards, or entries in a food plot's log.
    const placed = placeNotes(incomingNotes, all?.actionItems ?? [], all?.areas ?? [], (lng, lat) => propertyContaining(hub.properties, [lng, lat])?.id ?? null);
    for (const area of placed.areas) hub.saveArea(area);
    if (placed.items.length + placed.updated.length) hub.mergeRecords({ actionItems: [...placed.items, ...placed.updated] });
    // Cards checked off on a phone.
    for (const { card } of placed.checked) (input.changeCard ?? hub.saveActionItem)(card);
    const reports = incomingReports.map((r) => {
      const have = all?.reports.find((h) => h.id === r.id);
      return {
        ...r,
        // Phone hunts know their stand; link the property from it here.
        propertyId: r.propertyId ?? hub.markers.find((m) => m.id === r.standId)?.propertyId ?? null,
        weather: r.weather ?? have?.weather ?? null,
      };
    });
    const pins = incomingPins.map((p) => {
      const have = all?.fieldPins.find((h) => h.id === p.id);
      return have ? { ...p, status: have.status, markerId: have.markerId } : p;
    });
    const tracks = incomingTracks.map((t) => {
      const have = all?.fieldTracks.find((h) => h.id === t.id);
      return have ? { ...t, status: have.status, trailId: have.trailId } : t;
    });
    const merged = hub.mergeFromPhone({ reports, fieldPins: pins, fieldTracks: tracks });
    const result = { added: merged.added + placed.items.length + placed.areas.length, updated: merged.updated + placed.updated.length + placed.checked.length, checked: placed.checked };
    // The phone has no internet in the stand, so look up weather for its hunts now.
    for (const r of reports) {
      const have = all?.reports.find((h) => h.id === r.id);
      if (!r.weather && !(have && have.updatedAt >= r.updatedAt)) void fillWeather(r);
    }
    return result;
  };

  // Brings in a file saved by the phone's Send tab.
  const importPhone = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as PhoneFile;
      if (parsed.kind !== PHONE_FILE_KIND) throw new Error("That isn't a file from the phone's Send tab.");
      const notes = parsed.notes ?? [];
      const { added, updated } = bringInFromPhones(parsed.reports, parsed.pins, parsed.tracks ?? [], notes);
      setNotice(
        added + updated === 0
          ? 'Nothing new in that file.'
          : `Brought in ${parsed.pins.length} pin${parsed.pins.length === 1 ? '' : 's'}, ${parsed.reports.length} hunt${parsed.reports.length === 1 ? '' : 's'} and ${notes.length} note${notes.length === 1 ? '' : 's'} (${added} new, ${updated} updated).`,
      );
    } catch (error) {
      setNotice(`Could not import ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // Walks recorded on phones: look at one, turn it into a trail or (walked all the
  // way around) an area, or dismiss it.
  const handleFieldTrack = (id: string, action: 'show' | 'add' | 'area' | 'dismiss') => {
    const track = hub.fieldTracks.find((t) => t.id === id);
    if (!track) return;
    const points = unpackPoints(track.coords);
    if (points.length < 2) return;
    if (action === 'show') {
      const [w, s, e, n] = lineBounds({ type: 'LineString', coordinates: points });
      mapRef.current?.fitTo({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
    } else if (action === 'dismiss') {
      hub.saveFieldTrack({ ...track, status: 'dismissed' });
    } else if (action === 'area') {
      // The walk ends near where it began; the outline closes back to the first point.
      const ring = points.length > 3 && metersBetween(points[0], points[points.length - 1]) < 3 ? points.slice(0, -1) : points;
      if (ring.length < 3) {
        setNotice('This walk has too few points to make an area.');
        return;
      }
      const label = areaTypeInfo('other', hub.settings).label;
      const area: MapArea = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, ring[0])?.id ?? null,
        type: 'other',
        name: nextName(label, hub.areas),
        geometry: pointsToPolygon(ring),
        notes: track.loggedBy ? `Walked by ${track.loggedBy}` : null,
      };
      hub.saveArea(area);
      hub.saveFieldTrack({ ...track, status: 'added', areaId: area.id });
      setSelection({ kind: 'area', id: area.id });
      setNotice(`${area.name} is the shape you walked. Pick its type and name on its panel.`);
    } else {
      const trail: MapTrail = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, points[0])?.id ?? null,
        kind: 'path',
        name: track.name,
        line: { type: 'LineString', coordinates: points },
        notes: track.loggedBy ? `Walked by ${track.loggedBy}` : null,
        source: 'walked',
      };
      hub.saveTrail(trail);
      hub.saveFieldTrack({ ...track, status: 'added', trailId: trail.id });
      setSelection({ kind: 'trail', id: trail.id });
    }
  };

  // Soil sample pins from the phone go straight on the map (there can be a dozen
  // for one field), numbered on from the ones already there.
  useEffect(() => {
    const incoming = hub.fieldPins.filter((p) => p.status === 'new' && (p.type === 'soil_sample' || p.soil) && !p.deletedAt);
    if (!incoming.length) return;
    const used = new Set(hub.markers.map((m) => m.name));
    const label = pinTypeInfo('soil_sample').label;
    let n = 1;
    const markers: MapMarker[] = [];
    const pins: FieldPin[] = [];
    // A field picked on the phone's Soil tab names the cores after it: "Back Field core 3".
    const nameFor = (pin: FieldPin) => {
      if (pin.soil) {
        const test = pin.soil.fieldName ?? `Soil test ${new Date(pin.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
        let name = `${test} core ${pin.soil.sample}`;
        for (let k = 2; used.has(name); k++) name = `${test} core ${pin.soil.sample} (${k})`;
        return name;
      }
      while (used.has(`${label} ${n}`)) n += 1;
      return `${label} ${n}`;
    };
    for (const pin of [...incoming].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const name = nameFor(pin);
      used.add(name);
      const area = pin.soil?.areaId ? hub.areas.find((a) => a.id === pin.soil!.areaId) : undefined;
      const marker: MapMarker = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, [pin.lng, pin.lat])?.id ?? null,
        type: 'soil_sample',
        name,
        sampleOf: area?.id ?? null,
        soilRun: pin.soil ? { id: pin.soil.runId, fieldName: pin.soil.fieldName } : null,
        lng: pin.lng,
        lat: pin.lat,
        notes: pin.note,
        goodWinds: [],
        // When it was taken, so a soil test can pick up the samples for its date.
        createdAt: pin.createdAt,
      };
      markers.push(marker);
      pins.push({ ...pin, status: 'added', markerId: marker.id, updatedAt: new Date().toISOString() });
    }
    hub.mergeRecords({ markers, fieldPins: pins });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.fieldPins]);

  const handleFieldPin = (id: string, action: 'show' | 'add' | 'dismiss') => {
    const pin = hub.fieldPins.find((p) => p.id === id);
    if (!pin) return;
    const moving = pin.moveStandId ? (hub.markers.find((m) => m.id === pin.moveStandId) ?? null) : null;
    if (action === 'show') {
      mapRef.current?.flyTo(pin.lng, pin.lat);
    } else if (action === 'dismiss') {
      hub.saveFieldPin({ ...pin, status: 'dismissed' });
    } else if (moving) {
      // A stand or any pin moved in the field: same pin and history, new spot.
      hub.saveMarker({
        ...moving,
        lng: pin.lng,
        lat: pin.lat,
        propertyId: propertyContaining(hub.properties, [pin.lng, pin.lat])?.id ?? moving.propertyId,
        updatedAt: new Date().toISOString(),
      });
      hub.saveFieldPin({ ...pin, status: 'added', markerId: moving.id });
      setSelection({ kind: 'marker', id: moving.id });
      zoomTo({ kind: 'marker', id: moving.id });
    } else {
      const marker: MapMarker = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, [pin.lng, pin.lat])?.id ?? null,
        type: pin.type,
        name: nextName(pinTypeInfo(pin.type, hub.settings.customPinTypes).label, hub.markers),
        lng: pin.lng,
        lat: pin.lat,
        notes: pin.note,
        goodWinds: [],
      };
      hub.saveMarker(marker);
      hub.saveFieldPin({ ...pin, status: 'added', markerId: marker.id });
      setSelection({ kind: 'marker', id: marker.id });
      zoomTo({ kind: 'marker', id: marker.id });
    }
  };

  return { bringInFromPhones, fillWeather, reportLocation, handleFieldTrack, handleFieldPin, importPhone };
}
