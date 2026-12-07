import type { Position } from 'geojson';

import type { AreaGeometry, AreaType, MarkerType, TrailKind } from '@/types/models';

export type EditTarget = 'property' | 'section' | 'area' | 'trail';

// A shape's corners for reshaping: each outer ring without its repeated last
// point (holes are kept as they are), or a trail's points.
export function ringsOf(geometry: AreaGeometry): Position[][] {
  return geometry.type === 'Polygon' ? [geometry.coordinates[0].slice(0, -1)] : geometry.coordinates.map((poly) => poly[0].slice(0, -1));
}

export function withRings(geometry: AreaGeometry, rings: Position[][]): AreaGeometry {
  const close = (ring: Position[]) => [...ring, ring[0]];
  if (geometry.type === 'Polygon') return { type: 'Polygon', coordinates: [close(rings[0]), ...geometry.coordinates.slice(1)] };
  return { type: 'MultiPolygon', coordinates: geometry.coordinates.map((poly, i) => [close(rings[i]), ...poly.slice(1)]) };
}

export type TrailPickAction = 'split' | 'join' | 'trim';

export type Mode =
  | { kind: 'browse' }
  | { kind: 'place'; markerType: MarkerType }
  | { kind: 'draw'; target: 'property' }
  | { kind: 'draw'; target: 'section' }
  | { kind: 'draw'; target: 'area'; areaType: AreaType }
  | { kind: 'draw'; target: 'trail'; trailKind: TrailKind }
  // Reshaping a saved shape: drag its corners.
  | { kind: 'edit'; target: EditTarget; id: string }
  // Clicking the map picks where to split this trail, which trail to join it
  // to, or the two ends of a stretch to delete.
  | { kind: 'trailPick'; action: TrailPickAction; id: string; otherId?: string }
  | { kind: 'align' }
  // Clicking the map sets where a sighting in a hunt report happened.
  | { kind: 'placeSighting'; reportId: string; sightingId: string; step: 'from' | 'in' | 'out' };

// The next free name like "Bedding 3".
export function nextName(label: string, existing: { name: string }[]): string {
  const used = new Set(existing.map((r) => r.name));
  for (let n = 1; ; n++) if (!used.has(`${label} ${n}`)) return `${label} ${n}`;
}
