// Drawing scent on a map, shared by the hub's map and the phone's: cones in
// each stand's rating color, thermal paths, and streaks drifting along both.
import type { FeatureCollection, Polygon, Position } from 'geojson';
import type * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';

import type { StandRating } from '@/lib/standRating';
import { spreadRate, thermalBand, type ThermalPath, type ThermalPhase } from '@/lib/thermals';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

export interface ScentConeView {
  id: string;
  rating: StandRating;
  cone: Polygon;
}

// Where thermals carry scent from a stand: stand outward, [lng, lat].
export interface ThermalPathView {
  id: string;
  phase: ThermalPhase;
  ends: ThermalPath['ends'] | null;
  pull: number;
  points: [number, number][];
}

// Scent cone colors, matching the stand's rating: green good, yellow maybe,
// red bad (wrong wind, or scent into bedding), gray when no winds are set.
const CONE_COLORS: Record<StandRating, string> = { good: '#34c759', ok: '#ffcc00', bad: '#ff453a', unset: '#8e8e93' };
// The wind streaks inside: a pale tint of the same color, so they read as light moving over it.
const STREAK_COLORS: Record<StandRating, string> = { good: '#dcf8e3', ok: '#fff4c2', bad: '#ffd6d2', unset: '#ececf0' };

// Each cone is drawn as thin stacked layers, widest and longest first. Every
// layer has the same low opacity, so the shading deepens smoothly toward the
// middle and fades softly at the sides and far end, with no hard steps.
const CONE_BANDS = Array.from({ length: 9 }, (_, i) => ({ width: 1 - i * 0.105, length: 1 - i * 0.045 }));
const CONE_LAYER_OPACITY = 0.055;

// The same cone, narrowed around its middle and shortened (1 = unchanged).
function narrowCone(cone: Polygon, factor: number, lengthFactor = 1): Polygon {
  if (factor === 1 && lengthFactor === 1) return cone;
  const ring = cone.coordinates[0];
  const origin = ring[0];
  const cosLat = Math.cos((origin[1] * Math.PI) / 180);
  const arc = ring.slice(1, -1).map((p) => {
    const x = (p[0] - origin[0]) * cosLat;
    const y = p[1] - origin[1];
    return { bearing: Math.atan2(x, y), dist: Math.hypot(x, y) };
  });
  const mid = arc[Math.floor(arc.length / 2)].bearing;
  const narrowed = arc.map(({ bearing, dist }) => {
    let delta = bearing - mid;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    const b = mid + delta * factor;
    const d = dist * lengthFactor;
    return [origin[0] + (Math.sin(b) * d) / cosLat, origin[1] + Math.cos(b) * d];
  });
  return { type: 'Polygon', coordinates: [[origin, ...narrowed, origin]] };
}

// Where the drifting arrows are at time `now`: a few lanes across each cone,
// each with arrows staggered along it, moving from the stand out to the tip.
// Wind streaks in each cone: where across the cone each one runs (-1 left
// edge, 1 right), and how far along its trip it starts, so they don't move in step.
const STREAKS = [
  { lane: -0.62, offset: 0.0 },
  { lane: 0.08, offset: 0.13 },
  { lane: 0.55, offset: 0.27 },
  { lane: -0.3, offset: 0.41 },
  { lane: 0.32, offset: 0.58 },
  { lane: -0.05, offset: 0.72 },
  { lane: 0.7, offset: 0.86 },
];
// One trip from near the stand to the far end of the cone.
const STREAK_PERIOD_MS = 5200;
// A streak's length, as a share of the cone's length.
const STREAK_LENGTH = 0.16;
// How far a streak sways side to side, as a share of the cone's width there.
const STREAK_SWAY = 0.1;
// Tail to head: each piece a bit brighter and thicker, so streaks taper.
const STREAK_PIECES = [
  { from: 0, to: 0.4, opacity: 0.25, weight: 0.7 },
  { from: 0.35, to: 0.75, opacity: 0.55, weight: 0.9 },
  { from: 0.7, to: 1, opacity: 0.9, weight: 1 },
];

// Thermal paths: cool violet when falling (downhill), warm violet when rising.
// Easy to tell apart on any ground: cool blue as air sinks, warm amber as it rises.
const THERMAL_COLORS = { falling: '#4fb3ff', rising: '#ffb347', switching: '#c8c8d8' } as const;
const THERMAL_STREAK_COLOR = '#f1ecff';
const THERMAL_STREAKS = 3;
const THERMAL_PERIOD_MS = 7000;
// A streak's length as a share of the path.
const THERMAL_STREAK_LENGTH = 0.14;

// Stacked bands as shares of the full spread, and each one's opacity.
const THERMAL_BANDS = [1, 0.66, 0.33];
const THERMAL_BAND_OPACITY = 0.12;

// Streaks gliding along each thermal path, the same soft style as the cones.
function thermalStreakFeatures(paths: ThermalPathView[], now: number | null): FeatureCollection['features'] {
  const features: FeatureCollection['features'] = [];
  for (const path of paths) {
    const pts = path.points;
    if (pts.length < 2) continue;
    const cosLat = Math.cos((pts[0][1] * Math.PI) / 180);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * cosLat, pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    if (total === 0) continue;
    // The point a share t (0-1) of the way along the path.
    const at = (t: number): Position => {
      const d = Math.max(0, Math.min(1, t)) * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const span = cum[i] - cum[i - 1] || 1;
      const k = (d - cum[i - 1]) / span;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
    };
    for (let n = 0; n < THERMAL_STREAKS; n++) {
      const progress = now === null ? (n + 0.5) / THERMAL_STREAKS : (now / THERMAL_PERIOD_MS + n / THERMAL_STREAKS) % 1;
      const head = 0.06 + progress * 0.94;
      const tail = head - THERMAL_STREAK_LENGTH;
      const fade = now === null ? 0.6 : Math.sin(progress * Math.PI);
      if (fade <= 0.02 || tail <= 0) continue;
      for (const piece of STREAK_PIECES) {
        const coords: Position[] = [];
        for (let k = 0; k <= 4; k++) coords.push(at(tail + (head - tail) * (piece.from + ((piece.to - piece.from) * k) / 4)));
        features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { opacity: piece.opacity * fade * 0.9, weight: piece.weight, color: THERMAL_STREAK_COLOR } });
      }
    }
  }
  return features;
}

function scentArrowFeatures(cones: { cone: Polygon; rating: StandRating }[], now: number | null): FeatureCollection {
  const features: FeatureCollection['features'] = [];
  for (const { cone, rating } of cones) {
    const ring = cone.coordinates[0];
    const origin = ring[0];
    // Ring is: origin, arc points (left to right), origin.
    const arc = ring.slice(1, -1);
    if (arc.length < 3) continue;
    const cosLat = Math.cos((origin[1] * Math.PI) / 180);
    // Work in flat x/y (x squeezed by latitude) so sway is the same both ways.
    const toXY = (p: Position) => [(p[0] - origin[0]) * cosLat, p[1] - origin[1]];
    const toLngLat = (x: number, y: number): Position => [origin[0] + x / cosLat, origin[1] + y];
    const left = toXY(arc[0]);
    const right = toXY(arc[arc.length - 1]);
    const mid = toXY(arc[Math.floor(arc.length / 2)]);
    const length = Math.hypot(mid[0], mid[1]);
    if (length === 0) continue;
    // Down the cone, and across it (to the right).
    const along = [mid[0] / length, mid[1] / length];
    const across = [along[1], -along[0]];
    // Half the cone's width at its far end.
    const halfWidth = Math.abs((right[0] - left[0]) * across[0] + (right[1] - left[1]) * across[1]) / 2;
    // A pale tint of the cone, so streaks read as light moving over it.
    const color = STREAK_COLORS[rating];

    // A point at distance t (0 stand, 1 far end) along a lane, swaying gently.
    const pointAt = (lane: number, t: number, seed: number, phase: number): Position => {
      const sway = Math.sin((t * 2.2 + seed) * Math.PI * 2 + phase) * STREAK_SWAY;
      const side = (lane + sway) * halfWidth * t;
      return toLngLat(along[0] * length * t + across[0] * side, along[1] * length * t + across[1] * side);
    };

    STREAKS.forEach(({ lane, offset }, i) => {
      // Still streaks (reduced motion) sit at fixed spots and don't sway.
      const progress = now === null ? (i + 0.5) / STREAKS.length : (now / STREAK_PERIOD_MS + offset) % 1;
      const phase = now === null ? 0 : (now / 2600) % (Math.PI * 2);
      // Keep off the stand itself; fade in and out at the ends of the trip.
      const head = 0.14 + progress * (0.98 - 0.14);
      const tail = head - STREAK_LENGTH;
      const fade = now === null ? 0.7 : Math.sin(progress * Math.PI);
      if (fade <= 0.02 || tail <= 0.04) return;
      for (const piece of STREAK_PIECES) {
        const coords: Position[] = [];
        const steps = 4;
        for (let k = 0; k <= steps; k++) {
          const t = tail + (head - tail) * (piece.from + ((piece.to - piece.from) * k) / steps);
          coords.push(pointAt(lane, t, offset * 3, phase));
        }
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: coords },
          properties: { opacity: piece.opacity * fade, weight: piece.weight, color },
        });
      }
    });
  }
  return { type: 'FeatureCollection', features };
}

// ---------- Onto the map ----------

export function addScentLayers(map: maplibregl.Map) {
  map.addSource('scent', { type: 'geojson', data: EMPTY });
  // Scent cones sit over areas, so you can see one drifting into bedding.
  // Each cone is three stacked wedges (full, two-thirds and one-third width),
  // so it's darkest down the middle and fades out to the edges.
  map.addLayer({
    id: 'scent-fill',
    type: 'fill',
    source: 'scent',
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': CONE_LAYER_OPACITY, 'fill-antialias': true },
  });
  // Thermal scent paths: a wide soft glow with a fainter core, so it reads as
  // air drifting over the ground rather than a hard line.
  map.addSource('thermal', { type: 'geojson', data: EMPTY });
  // The spread: stacked bands, each narrower, so it's strongest down the
  // middle and fades softly to its edges, like the cones.
  map.addLayer({
    id: 'thermal-spread',
    type: 'fill',
    source: 'thermal',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': THERMAL_BAND_OPACITY, 'fill-antialias': true },
  });
  map.addLayer({
    id: 'thermal-pool',
    type: 'circle',
    source: 'thermal',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-color': ['get', 'color'],
      'circle-opacity': 0.32,
      'circle-blur': 0.9,
      'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 13, 6, 17, 60],
    },
  });
  map.addLayer({
    id: 'thermal-core',
    type: 'line',
    source: 'thermal',
    filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.45, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.2, 17, 2.5], 'line-blur': 0.8 },
  });
}

export function addStreakLayer(map: maplibregl.Map) {
  // Wind streaks flowing downwind inside each cone (moved by the animation in
  // MapView): soft, blurred lines that fade in, drift with a gentle sway and
  // fade out, brighter at the head so the direction reads without arrows.
  map.addSource('scent-arrows', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'scent-arrows',
    type: 'line',
    source: 'scent-arrows',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-opacity': ['get', 'opacity'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 13, ['*', 1.6, ['get', 'weight']], 17, ['*', 3, ['get', 'weight']]],
      'line-blur': 1.2,
    },
  });
}

export function coneFeatures(cones: ScentConeView[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: cones.flatMap((c) =>
      CONE_BANDS.map(({ width, length }, i) => ({
        type: 'Feature' as const,
        geometry: narrowCone(c.cone, width, length),
        properties: { id: c.id, band: i + 1, color: CONE_COLORS[c.rating] },
      })),
    ),
  };
}

export function thermalFeatures(paths: ThermalPathView[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: paths.flatMap((p) => [
      // The spread, widest first.
      ...THERMAL_BANDS.flatMap((factor) => {
        const band = thermalBand(p.points, spreadRate(p.pull) * factor, factor);
        return band ? [{ type: 'Feature' as const, geometry: band, properties: { id: p.id, color: THERMAL_COLORS[p.phase] } }] : [];
      }),
      {
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: p.points },
        properties: { id: p.id, color: THERMAL_COLORS[p.phase] },
      },
      // Where scent settles: pools in a low spot, or tops out on high ground.
      ...(p.ends === 'pools' || p.ends === 'ridge'
        ? [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: p.points[p.points.length - 1] }, properties: { id: p.id, color: THERMAL_COLORS[p.phase], pool: true } }]
        : []),
    ]),
  };
}

// Keeps the streaks drifting until the returned function is called, reading
// what's on the map each time. With "reduce motion" on they hold still.
export function flowStreaks(map: maplibregl.Map, current: () => { cones: ScentConeView[]; thermals: ThermalPathView[] }, everyMs = 33): () => void {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  let last = 0;
  let shown = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const { cones, thermals } = current();
    // Nothing to animate: clear once, then idle.
    if (cones.length === 0 && thermals.length === 0) {
      if (shown > 0) map.getSource<GeoJSONSource>('scent-arrows')?.setData(EMPTY);
      shown = 0;
      return;
    }
    // Still arrows only need to follow the slider, so update them less often.
    if (now - last < (reduceMotion ? 250 : everyMs)) return;
    last = now;
    shown = cones.length + thermals.length;
    const flow = scentArrowFeatures(cones, reduceMotion ? null : now);
    flow.features.push(...thermalStreakFeatures(thermals, reduceMotion ? null : now));
    map.getSource<GeoJSONSource>('scent-arrows')?.setData(flow);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
