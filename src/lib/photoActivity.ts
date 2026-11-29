// Deer activity from trail camera photos: where, when and which deer.
//
// Photos come in bursts, so they're grouped into visits: photos from the same
// camera less than 30 minutes apart are one visit (the usual way camera
// studies count separate events). A visit's count of each kind is the most
// seen in any one of its photos, not the total, so one doe standing in front
// of the camera for 40 photos is one doe.
import { tallyOf } from '@/lib/photos';
import { dayPartAt, type DayPart } from '@/lib/photoFilters';
import type { CameraPhoto, DeerKind, PhotoPlace } from '@/types/models';

const VISIT_GAP_MS = 30 * 60_000;
const DEER: DeerKind[] = ['buck', 'doe', 'fawn', 'unknown'];

export interface Visit {
  cameraId: string;
  start: number;
  place: PhotoPlace;
  // Most of each kind in one photo of the visit.
  counts: Partial<Record<DeerKind, number>>;
  bucks: string[];
  dayPart: DayPart | null;
  photos: number;
}

// Tagged photos into visits. `placeOf` and `spotOf` give a photo's place and its camera's [lng, lat].
export function visitsFrom(photos: CameraPhoto[], placeOf: (p: CameraPhoto) => PhotoPlace, spotOf: (cameraId: string) => [number, number] | null): Visit[] {
  const tagged = photos.filter((p) => tallyOf(p).some((t) => t.count > 0)).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  const open = new Map<string, { visit: Visit; last: number }>();
  const visits: Visit[] = [];
  for (const photo of tagged) {
    const time = Date.parse(photo.takenAt);
    const key = photo.cameraId;
    let current = open.get(key);
    if (!current || time - current.last > VISIT_GAP_MS) {
      const spot = spotOf(photo.cameraId);
      const visit: Visit = { cameraId: photo.cameraId, start: time, place: placeOf(photo), counts: {}, bucks: [], dayPart: spot ? dayPartAt(time, spot[1], spot[0]) : null, photos: 0 };
      visits.push(visit);
      current = { visit, last: time };
      open.set(key, current);
    }
    current.last = time;
    const v = current.visit;
    v.photos += 1;
    const inPhoto: Partial<Record<DeerKind, number>> = {};
    for (const t of tallyOf(photo)) {
      inPhoto[t.kind] = (inPhoto[t.kind] ?? 0) + t.count;
      if (t.buckName && !v.bucks.includes(t.buckName)) v.bucks.push(t.buckName);
    }
    for (const [kind, n] of Object.entries(inPhoto) as [DeerKind, number][]) v.counts[kind] = Math.max(v.counts[kind] ?? 0, n);
  }
  return visits;
}

export const hasDeer = (v: Visit) => DEER.some((k) => (v.counts[k] ?? 0) > 0);
export const hasBuck = (v: Visit) => (v.counts.buck ?? 0) > 0 || v.bucks.length > 0;

export interface PlaceRow {
  key: string;
  place: PhotoPlace;
  visits: number;
  buckVisits: number;
  // Share of its deer visits in daylight (null when the time of day isn't known).
  daylight: number | null;
  last: number;
}

export interface BuckRow {
  name: string;
  visits: number;
  daylight: number;
  first: number;
  last: number;
  // Places it was seen, most first.
  places: PhotoPlace[];
}

export interface Activity {
  deerVisits: number;
  buckVisits: number;
  // Deer counted over all visits (each visit's most in one photo).
  counts: Record<'buck' | 'doe' | 'fawn', number>;
  daylightBuckVisits: number;
  // Deer visits by week (Monday start) from the first to the last, and by hour of the day.
  weeks: { start: number; visits: number; buckVisits: number }[];
  hours: { visits: number; buckVisits: number }[];
  places: PlaceRow[];
  bucks: BuckRow[];
}

const placeKey = (p: PhotoPlace) => `${p.propertyId ?? ''}|${p.sectionId ?? ''}|${p.areaId ?? ''}`;

function weekStart(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function activityOf(visits: Visit[]): Activity {
  const deer = visits.filter(hasDeer);
  const counts = { buck: 0, doe: 0, fawn: 0 };
  for (const v of deer) {
    counts.buck += Math.max(v.counts.buck ?? 0, v.bucks.length);
    counts.doe += v.counts.doe ?? 0;
    counts.fawn += v.counts.fawn ?? 0;
  }

  // Weeks, with empty ones in between kept so gaps show.
  const weeks: Activity['weeks'] = [];
  if (deer.length) {
    const first = weekStart(deer[0].start);
    const last = weekStart(deer[deer.length - 1].start);
    const byWeek = new Map<number, { visits: number; buckVisits: number }>();
    for (const v of deer) {
      const w = byWeek.get(weekStart(v.start)) ?? { visits: 0, buckVisits: 0 };
      w.visits += 1;
      if (hasBuck(v)) w.buckVisits += 1;
      byWeek.set(weekStart(v.start), w);
    }
    for (let d = new Date(first); d.getTime() <= last; d.setDate(d.getDate() + 7)) {
      const start = weekStart(d.getTime());
      weeks.push({ start, ...(byWeek.get(start) ?? { visits: 0, buckVisits: 0 }) });
    }
  }

  const hours = Array.from({ length: 24 }, () => ({ visits: 0, buckVisits: 0 }));
  for (const v of deer) {
    const h = hours[new Date(v.start).getHours()];
    h.visits += 1;
    if (hasBuck(v)) h.buckVisits += 1;
  }

  const placeMap = new Map<string, { place: PhotoPlace; visits: number; buckVisits: number; day: number; known: number; last: number }>();
  for (const v of deer) {
    const key = placeKey(v.place);
    const row = placeMap.get(key) ?? { place: v.place, visits: 0, buckVisits: 0, day: 0, known: 0, last: 0 };
    row.visits += 1;
    if (hasBuck(v)) row.buckVisits += 1;
    if (v.dayPart) {
      row.known += 1;
      if (v.dayPart !== 'night') row.day += 1;
    }
    row.last = Math.max(row.last, v.start);
    placeMap.set(key, row);
  }
  const places = [...placeMap.entries()]
    .map(([key, r]) => ({ key, place: r.place, visits: r.visits, buckVisits: r.buckVisits, daylight: r.known ? r.day / r.known : null, last: r.last }))
    .sort((a, b) => b.visits - a.visits);

  const buckMap = new Map<string, { visits: number; daylight: number; first: number; last: number; places: Map<string, { place: PhotoPlace; n: number }> }>();
  for (const v of visits) {
    for (const name of v.bucks) {
      const row = buckMap.get(name) ?? { visits: 0, daylight: 0, first: v.start, last: v.start, places: new Map() };
      row.visits += 1;
      if (v.dayPart && v.dayPart !== 'night') row.daylight += 1;
      row.first = Math.min(row.first, v.start);
      row.last = Math.max(row.last, v.start);
      const pk = placeKey(v.place);
      row.places.set(pk, { place: v.place, n: (row.places.get(pk)?.n ?? 0) + 1 });
      buckMap.set(name, row);
    }
  }
  const bucks = [...buckMap.entries()]
    .map(([name, r]) => ({ name, visits: r.visits, daylight: r.daylight, first: r.first, last: r.last, places: [...r.places.values()].sort((a, b) => b.n - a.n).map((p) => p.place) }))
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));

  const buckVisits = deer.filter(hasBuck);
  return {
    deerVisits: deer.length,
    buckVisits: buckVisits.length,
    counts,
    daylightBuckVisits: buckVisits.filter((v) => v.dayPart && v.dayPart !== 'night').length,
    weeks,
    hours,
    places,
    bucks,
  };
}
