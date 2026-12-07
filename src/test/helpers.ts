// Small builders for tests: made-up places, plots, photos and stands.
import type { Position } from 'geojson';

import type { CameraPhoto, MapArea, MapMarker, PhotoPlace, PhotoTally, SoilTest } from '@/types/models';

export const LNG = -91.52;
export const LAT = 37.46;
const KX = 111_320 * Math.cos((LAT * Math.PI) / 180);
const KY = 110_540;

// A point x meters east and y meters north of the test origin.
export const P = (x: number, y: number): Position => [LNG + x / KX, LAT + y / KY];
// Back to meters, rounded.
export const M = (p: Position): [number, number] => [Math.round((p[0] - LNG) * KX), Math.round((p[1] - LAT) * KY)];
// A closed ring from points in meters.
export const ring = (...pts: [number, number][]): Position[] => {
  const r = pts.map(([x, y]) => P(x, y));
  return [...r, r[0]];
};

export function area(id: string, ringPts: [number, number][], extra: Partial<MapArea> = {}): MapArea {
  return {
    id,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    propertyId: 'prop',
    type: 'food_plot',
    name: id,
    geometry: { type: 'Polygon', coordinates: [ring(...ringPts)] },
    notes: null,
    ...extra,
  };
}

export function soilTest(fields: Partial<SoilTest>): SoilTest {
  return {
    id: 't',
    date: '2026-06-01',
    lab: 'MU',
    crop: null,
    ph: 6.5,
    bufferPh: null,
    p: 50,
    k: 280,
    ca: null,
    mg: null,
    units: 'lb_acre',
    om: 3,
    cec: 15,
    lime: null,
    limeUnits: 'tons',
    limeEnm: null,
    nLbs: null,
    pLbs: null,
    kLbs: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    ...fields,
  };
}

export function photo(id: string, takenAt: string, tally: PhotoTally[], extra: Partial<CameraPhoto> = {}): CameraPhoto {
  return {
    id,
    createdAt: takenAt,
    updatedAt: takenAt,
    deletedAt: null,
    cameraId: 'cam',
    file: `${id}.jpg`,
    originalName: `${id}.jpg`,
    originalSize: 1,
    takenAt,
    status: tally.length ? 'animal' : 'new',
    kinds: tally.map((t) => t.kind),
    tally,
    notes: null,
    batchId: 'b1',
    ...extra,
  };
}

export function marker(id: string, type: string, lng: number, lat: number, extra: Partial<MapMarker> = {}): MapMarker {
  return {
    id,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    propertyId: 'prop',
    type,
    name: id,
    lat,
    lng,
    notes: null,
    goodWinds: [],
    ...extra,
  };
}

export const place = (areaId: string | null): PhotoPlace => ({ propertyId: 'prop', sectionId: null, areaId });
