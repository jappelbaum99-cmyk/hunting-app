// How many stands each property has, and how thick they are on it.
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';

import { acresOf } from '@/lib/geo';
import type { AreaGeometry } from '@/types/models';

export interface StandDensity {
  id: string;
  name: string;
  stands: number;
  acres: number;
  acresPerStand: number;
}

// One row for each property with a stand on it, most stands first. A stand
// counts once, on the first property it's inside.
export function standDensity(stands: { lat: number; lng: number }[], properties: { id: string; name: string; boundary: AreaGeometry }[]): StandDensity[] {
  const counts = new Map<string, number>();
  for (const s of stands) {
    const home = properties.find((p) => booleanPointInPolygon([s.lng, s.lat], p.boundary));
    if (home) counts.set(home.id, (counts.get(home.id) ?? 0) + 1);
  }
  return properties
    .filter((p) => counts.has(p.id))
    .map((p) => {
      const n = counts.get(p.id) as number;
      const acres = acresOf(p.boundary);
      return { id: p.id, name: p.name, stands: n, acres, acresPerStand: acres / n };
    })
    .sort((a, b) => b.stands - a.stands || a.name.localeCompare(b.name));
}

// "40", or "7.5" when small enough for the half to matter.
export const roundAcres = (acres: number) => (acres < 10 ? String(Math.round(acres * 10) / 10) : Math.round(acres).toLocaleString());
