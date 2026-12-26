// Snapping while drawing: a click near an existing line lands exactly on it,
// so sections and areas share the property line instead of almost touching it.
// Distances are measured on screen, so snapping feels the same at any zoom.
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { Position } from 'geojson';

import type { AreaGeometry } from '@/types/models';

export interface Snap {
  position: [number, number];
  // A corner of the line, or somewhere along it.
  kind: 'vertex' | 'edge';
}

type Project = (lngLat: [number, number]) => { x: number; y: number };

// Every ring (outline) of the shapes, as lng/lat points.
export function ringsOf(geometries: AreaGeometry[]): Position[][] {
  return geometries.flatMap((g) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()));
}

// Corners win over edges when both are in reach: hitting an exact corner is
// almost always what's wanted.
export function findSnap(
  cursor: { x: number; y: number },
  rings: Position[][],
  tolerancePx: number,
  project: Project,
): Snap | null {
  if (tolerancePx <= 0) return null;
  let bestVertex: { d: number; p: [number, number] } | null = null;
  let bestEdge: { d: number; p: [number, number] } | null = null;

  for (const ring of rings) {
    const screen = ring.map((p) => project([p[0], p[1]]));
    for (let i = 0; i < ring.length; i++) {
      const a = screen[i];
      const d = Math.hypot(a.x - cursor.x, a.y - cursor.y);
      if (d <= tolerancePx && (!bestVertex || d < bestVertex.d)) bestVertex = { d, p: [ring[i][0], ring[i][1]] };

      if (i === ring.length - 1) continue;
      const b = screen[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      if (len2 === 0) continue;
      // Closest point on segment a-b to the cursor, as a fraction along it.
      const t = Math.max(0, Math.min(1, ((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / len2));
      const ed = Math.hypot(a.x + t * dx - cursor.x, a.y + t * dy - cursor.y);
      if (ed <= tolerancePx && (!bestEdge || ed < bestEdge.d)) {
        // Interpolating lng/lat is accurate enough over one property edge.
        const [p, q] = [ring[i], ring[i + 1]];
        bestEdge = { d: ed, p: [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])] };
      }
    }
  }

  if (bestVertex) return { position: bestVertex.p, kind: 'vertex' };
  if (bestEdge) return { position: bestEdge.p, kind: 'edge' };
  return null;
}

// How far a drawn edge can stray and still count as following a line, and how
// long it has to keep that up. A line that only touches or crosses a boundary
// stays short of the length, so it's left as drawn.
const FOLLOW_DISTANCE_M = 15;
const FOLLOW_MIN_LENGTH_M = 40;

interface NearLine {
  line: number;
  // Distance along the line, and the closest point on it.
  along: number;
  at: Position;
}

// Snapped clicks still leave gaps, because the straight edges between them cut
// across a boundary's bends. Where a closed ring runs close to one of the
// closed lines, this swaps that stretch for the line itself, so the two share
// an edge. Returns the same ring when nothing changes. Edges `keep` says yes to
// stay as drawn, however close they run.
export function followNearbyLines(ring: Position[], lines: Position[][], keep: (a: Position, b: Position) => boolean = () => false): Position[] {
  const distanceM = FOLLOW_DISTANCE_M;
  const minLengthM = FOLLOW_MIN_LENGTH_M;
  if (ring.length < 4 || lines.length === 0) return ring;

  // Flat meters are accurate enough across one property.
  const scaleX = 111320 * Math.cos((ring[0][1] * Math.PI) / 180);
  const scaleY = 110540;
  const gapM = (a: Position, b: Position) => Math.hypot((a[0] - b[0]) * scaleX, (a[1] - b[1]) * scaleY);
  const areaM2 = (r: Position[]) => {
    let sum = 0;
    for (let i = 0; i < r.length - 1; i++) sum += r[i][0] * scaleX * (r[i + 1][1] * scaleY) - r[i + 1][0] * scaleX * (r[i][1] * scaleY);
    return Math.abs(sum) / 2;
  };

  const targets = lines
    .filter((line) => line.length >= 4)
    .map((line) => {
      const distances = [0];
      for (let i = 1; i < line.length; i++) distances.push(distances[i - 1] + gapM(line[i - 1], line[i]));
      return { line, distances, total: distances[distances.length - 1] };
    });

  const nearestLine = (p: Position): NearLine | null => {
    let best: (NearLine & { gap: number }) | null = null;
    targets.forEach(({ line, distances }, lineIndex) => {
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const dx = (b[0] - a[0]) * scaleX;
        const dy = (b[1] - a[1]) * scaleY;
        const len2 = dx * dx + dy * dy;
        if (len2 === 0) continue;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * scaleX * dx + (p[1] - a[1]) * scaleY * dy) / len2));
        const at = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        const gap = gapM(p, at);
        if (gap <= distanceM && (!best || gap < best.gap)) best = { gap, line: lineIndex, along: distances[i] + t * (distances[i + 1] - distances[i]), at };
      }
    });
    return best;
  };

  // Walk the drawn edges in small steps, noting which line each step is near.
  const stepM = distanceM / 3;
  const samples: { at: Position; corner: boolean; near: NearLine | null }[] = [];
  let perimeter = 0;
  const kept = ring.slice(0, -1).map((p, i) => keep(p, ring[i + 1]));
  for (let i = 0; i < ring.length - 1; i++) {
    const [a, b] = [ring[i], ring[i + 1]];
    const length = gapM(a, b);
    perimeter += length;
    const steps = Math.max(1, Math.ceil(length / stepM));
    for (let s = 0; s < steps; s++) {
      const at = [a[0] + (s / steps) * (b[0] - a[0]), a[1] + (s / steps) * (b[1] - a[1])];
      let near = s > 0 && kept[i] ? null : nearestLine(at);
      // A kept edge's end stays put too, unless it's on the line already.
      if (s === 0 && near && (kept[i] || kept[(i + kept.length - 1) % kept.length]) && gapM(at, near.at) > ON_LINE_M) near = null;
      samples.push({ at, corner: s === 0, near });
    }
  }
  const sameLine = (a: NearLine | null, b: NearLine | null) => (a && b ? a.line === b.line : a === b);

  // Start where a stretch begins, so none gets split across the ring's seam.
  const start = samples.findIndex((sample, i) => !sameLine(sample.near, samples[(i + samples.length - 1) % samples.length].near));
  if (start === -1) {
    // The whole ring is near one line. It's only a trace of that line if the
    // lengths agree; a thin sliver beside the line must not become the line.
    const whole = samples[0].near && targets[samples[0].near.line];
    return whole && Math.abs(whole.total - perimeter) <= whole.total * 0.25 ? whole.line.map((p) => [...p]) : ring;
  }
  const ordered = [...samples.slice(start), ...samples.slice(0, start)];

  // The part of a line between two points, the way the drawing went along it.
  const lineBetween = (from: NearLine, to: NearLine, progress: number) => {
    const { line, distances, total } = targets[from.line];
    const span = Math.abs(progress);
    const corners: { offset: number; p: Position }[] = [];
    for (let i = 0; i < line.length - 1; i++) {
      const offset = progress >= 0 ? (distances[i] - from.along + total) % total : (from.along - distances[i] + total) % total;
      if (offset > 0 && offset < span) corners.push({ offset, p: line[i] });
    }
    corners.sort((a, b) => a.offset - b.offset);
    return [from.at, ...corners.map((c) => c.p), to.at];
  };

  const next: Position[] = [];
  let changed = false;
  for (let i = 0; i < ordered.length; ) {
    const near = ordered[i].near;
    let end = i;
    while (end + 1 < ordered.length && sameLine(ordered[end + 1].near, near)) end++;
    let replacement: Position[] | null = null;
    // Only the stretch between the shape's own corners follows the line. A run
    // also takes in the first bit of an edge that leaves the line (a section's
    // dividing line, say); following that would slide the corner where the
    // divider meets the line sideways, so neighbors stop meeting.
    let first = i;
    while (first <= end && !ordered[first].corner) first++;
    let lastCorner = end;
    while (lastCorner >= first && !ordered[lastCorner].corner) lastCorner--;
    const from = first < lastCorner ? ordered[first].near : null;
    const last = first < lastCorner ? ordered[lastCorner].near : null;
    if (near && from && last) {
      const { total } = targets[near.line];
      let length = 0;
      let progress = 0;
      for (let k = first; k < lastCorner; k++) {
        length += gapM(ordered[k].at, ordered[k + 1].at);
        // Each step is short, so a big jump is the line's start/end seam.
        const step = (ordered[k + 1].near as NearLine).along - (ordered[k].near as NearLine).along;
        progress += step > total / 2 ? step - total : step < -total / 2 ? step + total : step;
      }
      // A far longer way along the line means this isn't really following it.
      if (length >= minLengthM && Math.abs(progress) <= length * 1.5 + 2 * distanceM) replacement = lineBetween(from, last, progress);
    }
    if (replacement) {
      next.push(...replacement);
      changed = true;
    } else {
      for (let k = i; k <= end; k++) if (ordered[k].corner) next.push(ordered[k].at);
    }
    i = end + 1;
  }
  if (!changed) return ring;

  const cleaned = next.filter((p, i) => i === 0 || gapM(p, next[i - 1]) > 0.01);
  if (gapM(cleaned[0], cleaned[cleaned.length - 1]) > 0.01) cleaned.push(cleaned[0]);
  else cleaned[cleaned.length - 1] = cleaned[0];
  // Keep what was drawn if following would collapse the shape, as with a thin
  // strip whose two long sides are both near the line.
  return cleaned.length >= 4 && areaM2(cleaned) >= areaM2(ring) / 2 ? cleaned : ring;
}

// A corner this close to a line is on it.
const ON_LINE_M = 0.1;

const onLines = (p: Position, lines: Position[][]) => {
  const L = localOf(p);
  return lines.some((line) => toLine(L, p, line) <= ON_LINE_M);
};

// A new shape follows the property line where it's drawn close to it, except
// along edges drawn on a neighbor's: those were lined up with it on purpose.
export function followDrawn(ring: Position[], lines: Position[][], neighbors: Position[][]): Position[] {
  return followNearbyLines(ring, lines, (a, b) => {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return neighbors.some((n) => [a, b, mid].every((p) => onLines(p, [n]))) && ![a, b, mid].every((p) => onLines(p, lines));
  });
}

// A reshaped one keeps its corners where they were put. Only an edge with both
// ends on the property line follows the line's bends between them.
export function followReshaped(ring: Position[], lines: Position[][]): Position[] {
  const next = followNearbyLines(ring, lines, (a, b) => !(onLines(a, lines) && onLines(b, lines)));
  // No bends to add: nothing to change.
  return next.length === ring.length ? ring : next;
}

// The outlines of an area to line a shape up with: the opening the shape sits
// in, if it sits in one, not the area's far side.
export function edgesFacing(shape: Position[], geometry: AreaGeometry): Position[][] {
  const middle = [shape.reduce((t, p) => t + p[0], 0) / shape.length, shape.reduce((t, p) => t + p[1], 0) / shape.length];
  const holes = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flatMap((poly) => poly.slice(1));
  const around = holes.filter((h) => booleanPointInPolygon(middle, { type: 'Polygon', coordinates: [h] }));
  return around.length ? around : ringsOf([geometry]);
}

// How far a shape's edge can be from a trail and still be pulled onto it, and
// how long it has to run beside it, for "Follow a trail".
export const TRAIL_FOLLOW_DISTANCE_M = 30;
const TRAIL_FOLLOW_MIN_LENGTH_M = 25;

// Where a shape's edge runs beside a trail (within distanceM), that stretch is
// swapped for the trail itself, so the trail is the true border and two shapes
// on either side of it meet exactly. Trails are open lines (unlike property
// lines), each part followed separately. Takes and returns a closed ring (first
// point repeated at the end); returns the same ring when nothing changes.
export function followTrail(ring: Position[], parts: Position[][], distanceM = TRAIL_FOLLOW_DISTANCE_M): Position[] {
  if (ring.length < 4 || parts.length === 0) return ring;
  const scaleX = 111320 * Math.cos((ring[0][1] * Math.PI) / 180);
  const scaleY = 110540;
  const gapM = (a: Position, b: Position) => Math.hypot((a[0] - b[0]) * scaleX, (a[1] - b[1]) * scaleY);
  const areaM2 = (r: Position[]) => {
    let sum = 0;
    for (let i = 0; i < r.length - 1; i++) sum += r[i][0] * scaleX * (r[i + 1][1] * scaleY) - r[i + 1][0] * scaleX * (r[i][1] * scaleY);
    return Math.abs(sum) / 2;
  };
  const lines = parts
    .filter((line) => line.length >= 2)
    .map((line) => {
      const distances = [0];
      for (let i = 1; i < line.length; i++) distances.push(distances[i - 1] + gapM(line[i - 1], line[i]));
      return { line, distances };
    });

  // The closest point on any trail part within distanceM, and how far along that part it is.
  const nearest = (p: Position): (NearLine & { dir: [number, number] }) | null => {
    let best: (NearLine & { gap: number; dir: [number, number] }) | null = null;
    lines.forEach(({ line, distances }, lineIndex) => {
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const dx = (b[0] - a[0]) * scaleX;
        const dy = (b[1] - a[1]) * scaleY;
        const len2 = dx * dx + dy * dy;
        if (len2 === 0) continue;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * scaleX * dx + (p[1] - a[1]) * scaleY * dy) / len2));
        const at = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        const gap = gapM(p, at);
        const len = Math.sqrt(len2);
        if (gap <= distanceM && (!best || gap < best.gap)) best = { gap, line: lineIndex, along: distances[i] + t * (distances[i + 1] - distances[i]), at, dir: [dx / len, dy / len] };
      }
    });
    return best;
  };

  // Walk the shape's edges in short steps, noting the trail each step is beside.
  const stepM = Math.max(2, distanceM / 4);
  // near: the trail beside an edge running alongside it; raw: any trail close by.
  const samples: { at: Position; corner: boolean; near: NearLine | null; raw: NearLine | null }[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const [a, b] = [ring[i], ring[i + 1]];
    const length = gapM(a, b);
    const steps = Math.max(1, Math.ceil(length / stepM));
    const edge = [((b[0] - a[0]) * scaleX) / (length || 1), ((b[1] - a[1]) * scaleY) / (length || 1)];
    for (let s = 0; s < steps; s++) {
      const at = [a[0] + (s / steps) * (b[0] - a[0]), a[1] + (s / steps) * (b[1] - a[1])];
      // Only an edge running alongside the trail follows it; one that comes in
      // across the trail keeps its line, so the corner lands where it meets it.
      const n = nearest(at);
      const alongside = n && Math.abs(edge[0] * n.dir[0] + edge[1] * n.dir[1]) >= 0.7;
      samples.push({ at, corner: s === 0, near: alongside ? n : null, raw: n });
    }
  }
  const sameLine = (a: NearLine | null, b: NearLine | null) => (a && b ? a.line === b.line : a === b);
  const start = samples.findIndex((sample, i) => !sameLine(sample.near, samples[(i + samples.length - 1) % samples.length].near));
  // All of it beside one trail (a strip along it): following would flatten it.
  if (start === -1) return ring;
  const ordered = [...samples.slice(start), ...samples.slice(0, start)];

  // The trail between two points on it, in the order the shape's edge runs.
  const trailBetween = (from: NearLine, to: NearLine): Position[] => {
    const { line, distances } = lines[from.line];
    const [lo, hi] = from.along <= to.along ? [from.along, to.along] : [to.along, from.along];
    const inside = line.filter((_, i) => distances[i] > lo && distances[i] < hi);
    if (from.along > to.along) inside.reverse();
    return [from.at, ...inside, to.at];
  };

  const next: Position[] = [];
  let changed = false;
  // The corner that ends a stretch along the trail lands on the trail too.
  const consumed = new Set<number>();
  for (let i = 0; i < ordered.length; ) {
    const near = ordered[i].near;
    let end = i;
    while (end + 1 < ordered.length && sameLine(ordered[end + 1].near, near)) end++;
    let length = 0;
    for (let k = i; k < end; k++) length += gapM(ordered[k].at, ordered[k + 1].at);
    if (near && length >= TRAIL_FOLLOW_MIN_LENGTH_M) {
      let to = ordered[end].near as NearLine;
      const after = (end + 1) % ordered.length;
      const corner = ordered[after];
      if (corner.corner && corner.raw && corner.raw.line === near.line) {
        to = corner.raw;
        consumed.add(after);
      }
      next.push(...trailBetween(ordered[i].near as NearLine, to));
      changed = true;
    } else {
      for (let k = i; k <= end; k++) if (ordered[k].corner && !consumed.has(k)) next.push(ordered[k].at);
    }
    i = end + 1;
  }
  if (!changed) return ring;
  const cleaned = next.filter((p, i) => i === 0 || gapM(p, next[i - 1]) > 0.01);
  if (gapM(cleaned[0], cleaned[cleaned.length - 1]) > 0.01) cleaned.push(cleaned[0]);
  else cleaned[cleaned.length - 1] = cleaned[0];
  // Keep the shape as it was if following would collapse it.
  return cleaned.length >= 4 && areaM2(cleaned) >= areaM2(ring) / 3 ? cleaned : ring;
}

// How far an edge can be from a neighbor's and still be blended into it, when
// you ask for it in Edit shape (wider than the automatic blend while drawing).
export const BLEND_DISTANCE_M = 30;
export const BLEND_MIN_LENGTH_M = 25;

// Drops corners where the outline doubles straight back on itself (a spike left
// when a corner sat just past where a neighbor's edge ends). Open ring in, open ring out.
export function removeSpikes(ring: Position[]): Position[] {
  let pts = ring;
  for (let pass = 0; pass < 3; pass++) {
    const next = pts.filter((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[(i + 1) % pts.length];
      const u = [p[0] - a[0], p[1] - a[1]];
      const v = [b[0] - p[0], b[1] - p[1]];
      const lu = Math.hypot(u[0], u[1]);
      const lv = Math.hypot(v[0], v[1]);
      if (lu === 0 || lv === 0) return false;
      return (u[0] * v[0] + u[1] * v[1]) / (lu * lv) > -0.98;
    });
    if (next.length === pts.length || next.length < 3) return next.length < 3 ? pts : next;
    pts = next;
  }
  return pts;
}

// ---------- Match part of the edge ----------
// In Edit shape, pick two corners: the stretch of the shape's edge between them
// (the side facing the neighbor) is swapped for the neighbor's own edge between
// the same two spots, corner for corner, so the two shapes share that edge
// exactly. Unlike blending there's no distance limit, only that the neighbor
// is within MATCH_REACH_M.

export const MATCH_REACH_M = 250;

interface Local {
  x(p: Position): number;
  y(p: Position): number;
}

function localOf(p0: Position): Local {
  const kx = 111_320 * Math.cos((p0[1] * Math.PI) / 180);
  return { x: (p) => p[0] * kx, y: (p) => p[1] * 110_540 };
}

// Nearest spot on segment a-b to p, as t (0-1) and the distance in meters.
function onSegment(L: Local, p: Position, a: Position, b: Position): { t: number; d: number } {
  const ax = L.x(a), ay = L.y(a);
  const dx = L.x(b) - ax, dy = L.y(b) - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((L.x(p) - ax) * dx + (L.y(p) - ay) * dy) / len2));
  return { t, d: Math.hypot(L.x(p) - (ax + t * dx), L.y(p) - (ay + t * dy)) };
}

// Distance from p to a polyline, meters.
function toLine(L: Local, p: Position, line: Position[]): number {
  let best = Infinity;
  for (let k = 0; k < line.length - 1; k++) best = Math.min(best, onSegment(L, p, line[k], line[k + 1]).d);
  return best;
}

// Where p lands on a closed ring: the segment, how far along it, and the spot.
function projectOnRing(L: Local, p: Position, ring: Position[]): { seg: number; t: number; at: Position; d: number } {
  let best = { seg: 0, t: 0, at: ring[0], d: Infinity };
  for (let k = 0; k < ring.length - 1; k++) {
    const { t, d } = onSegment(L, p, ring[k], ring[k + 1]);
    if (d < best.d) best = { seg: k, t, at: [ring[k][0] + t * (ring[k + 1][0] - ring[k][0]), ring[k][1] + t * (ring[k + 1][1] - ring[k][1])], d };
  }
  return best;
}

// The ring's corners from spot a to spot b (projections), going forward or back.
function ringPath(ring: Position[], a: { seg: number; t: number }, b: { seg: number; t: number }, forward: boolean): Position[] {
  const corners = ring.slice(0, -1);
  const n = corners.length;
  const out: Position[] = [];
  if (forward) {
    // After a's segment start, up to and including b's segment start.
    if (a.seg === b.seg && b.t >= a.t) return out;
    for (let k = (a.seg + 1) % n, guard = 0; guard <= n; k = (k + 1) % n, guard++) {
      out.push(corners[k]);
      if (k === b.seg) break;
    }
  } else {
    // a's segment start, back round to just after b's segment start.
    if (a.seg === b.seg && b.t <= a.t) return out;
    const stop = (b.seg + 1) % n;
    for (let k = a.seg, guard = 0; guard < n; k = (k - 1 + n) % n, guard++) {
      out.push(corners[k]);
      if (k === stop) break;
    }
  }
  return out;
}

// The shape's open ring with the stretch from corner i to corner j (the side
// nearest a target) matched to the nearest target ring. Targets are closed
// rings. Returns null when no target is within reach.
// `open` marks targets that are lines (trails), not closed rings.
export function matchStretch(ring: Position[], i: number, j: number, targets: Position[][], open: boolean[] = []): { ring: Position[]; target: number } | null {
  const n = ring.length;
  if (n < 3 || i === j || targets.length === 0) return null;
  const L = localOf(ring[i]);
  const arc = (from: number, to: number) => {
    const idx: number[] = [];
    for (let k = from; ; k = (k + 1) % n) {
      idx.push(k);
      if (k === to) break;
    }
    return idx;
  };
  // Which way round the shape, and which target: the stretch that runs closest to a target.
  let best: { idx: number[]; target: number; score: number } | null = null;
  for (const idx of [arc(i, j), arc(j, i)]) {
    const pts = idx.map((k) => ring[k]);
    // Midpoints too, so a stretch with few corners is judged along its length.
    const probes = [...pts, ...pts.slice(0, -1).map((p, k) => [(p[0] + pts[k + 1][0]) / 2, (p[1] + pts[k + 1][1]) / 2] as Position)];
    targets.forEach((t, ti) => {
      const score = probes.reduce((s, p) => s + toLine(L, p, t), 0) / probes.length;
      if (!best || score < best.score) best = { idx, target: ti, score };
    });
  }
  if (!best) return null;
  const chosen = best as { idx: number[]; target: number; score: number };
  const target = targets[chosen.target];
  const start = ring[chosen.idx[0]];
  const end = ring[chosen.idx[chosen.idx.length - 1]];
  const a = projectOnRing(L, start, target);
  const b = projectOnRing(L, end, target);
  if (a.d > MATCH_REACH_M || b.d > MATCH_REACH_M) return null;

  // The neighbor's edge between the two spots: the way round that runs along the stretch.
  const stretch = chosen.idx.map((k) => ring[k]);
  // A line has one way between the spots; a ring has two.
  const ways = open[chosen.target]
    ? [a.seg < b.seg || (a.seg === b.seg && a.t <= b.t) ? target.slice(a.seg + 1, b.seg + 1) : target.slice(b.seg + 1, a.seg + 1).reverse()]
    : [ringPath(target, a, b, true), ringPath(target, a, b, false)];
  const costOf = (path: Position[]) => {
    const line = [a.at, ...path, b.at];
    const probes = [...line, ...line.slice(0, -1).map((p, k) => [(p[0] + line[k + 1][0]) / 2, (p[1] + line[k + 1][1]) / 2] as Position)];
    return probes.reduce((s, p) => s + toLine(L, p, stretch), 0) / probes.length;
  };
  const path = ways.length === 1 || costOf(ways[0]) <= costOf(ways[1]) ? ways[0] : ways[1];

  // The new ring: the matched edge, then the rest of the shape back round to it.
  const inArc = new Set(chosen.idx);
  const rest: Position[] = [];
  for (let k = (chosen.idx[chosen.idx.length - 1] + 1) % n; !inArc.has(k); k = (k + 1) % n) rest.push(ring[k]);
  const next = [a.at, ...path, b.at, ...rest];
  const cleaned = next.filter((p, k) => {
    const q = next[(k + 1) % next.length];
    return Math.hypot(L.x(p) - L.x(q), L.y(p) - L.y(q)) > 0.05;
  });
  if (cleaned.length < 3) return null;
  return { ring: removeSpikes(cleaned), target: chosen.target };
}
