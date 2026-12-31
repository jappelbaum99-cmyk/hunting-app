// Which bedding areas and sanctuaries a thermal path carries scent into. The
// scent spreads as it drifts, so it's the widening band drawn on the map that
// counts, not just the line down its middle.
import booleanIntersects from '@turf/boolean-intersects';

import { boundsOf } from '@/lib/geo';
import { spreadRate, thermalBand, type ReachOf } from '@/lib/thermals';
import type { AreaGeometry } from '@/types/models';

// The inner part of the band, where scent is strong enough to count as in there.
const STRONG = 0.66;

export function reachInto(areas: { name: string; geometry: AreaGeometry }[]): ReachOf {
  const boxed = areas.map((a) => ({ ...a, box: boundsOf(a.geometry) }));
  return (path, pull) => {
    const into: string[] = [];
    const near: string[] = [];
    if (boxed.length === 0) return { into, near };
    const rate = spreadRate(pull);
    const line = { type: 'LineString' as const, coordinates: path };
    const outer = thermalBand(path, rate, 1);
    const inner = thermalBand(path, rate * STRONG, STRONG);
    const [w, s, e, n] = boundsOf(outer ?? { type: 'Polygon', coordinates: [path] });
    for (const { name, geometry, box } of boxed) {
      if (box[0] > e || box[2] < w || box[1] > n || box[3] < s) continue;
      if (booleanIntersects(line, geometry) || (inner && booleanIntersects(inner, geometry))) into.push(name);
      else if (outer && booleanIntersects(outer, geometry)) near.push(name);
    }
    return { into, near };
  };
}
