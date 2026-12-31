// Deer activity from trail camera photos: where, when and which deer.
//
// Photos come in bursts, so they're grouped into visits: photos from the same
// camera less than 30 minutes apart are one visit (the usual way camera
// studies count separate events). A visit's count of each kind is the most
// seen in any one of its photos, not the total, so one doe standing in front
// of the camera for 40 photos is one doe.
import { tallyOf } from '@/lib/photos';
import { dayPartAt, inShootingLight, type DayPart } from '@/lib/photoFilters';
import type { CameraPhoto, DeerKind, PhotoPlace } from '@/types/models';

const VISIT_GAP_MS = 30 * 60_000;
// The same buck back within this long is still the same visit: a buck feeding
// in and out of view all evening, or walking past two cameras, is one buck.
export const SAME_BUCK_MS = 60 * 60_000;
const DEER: DeerKind[] = ['buck', 'doe', 'fawn', 'unknown'];

export interface Visit {
  cameraId: string;
  start: number;
  // Its last photo.
  end: number;
  place: PhotoPlace;
  // Most of each kind in one photo of the visit.
  counts: Partial<Record<DeerKind, number>>;
  bucks: string[];
  // The lightest it was in any photo of the visit (null when the sun there isn't known).
  dayPart: DayPart | null;
  // The same for just the photos with a buck in them, and whether one of those
  // was taken in shooting light.
  buckPart: DayPart | null;
  buckInLight: boolean;
  photos: number;
}

const LIGHT: Record<DayPart, number> = { night: 0, twilight: 1, day: 2 };
const lighter = (a: DayPart | null, b: DayPart | null) => (a === null || b === null ? (a ?? b) : LIGHT[b] > LIGHT[a] ? b : a);

// Tagged photos into visits. `placeOf` and `spotOf` give a photo's place and its camera's [lng, lat].
export function visitsFrom(photos: CameraPhoto[], placeOf: (p: CameraPhoto) => PhotoPlace, spotOf: (cameraId: string) => [number, number] | null): Visit[] {
  const tagged = photos.filter((p) => tallyOf(p).some((t) => t.count > 0)).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  const open = new Map<string, { visit: Visit; last: number }>();
  const visits: Visit[] = [];
  for (const photo of tagged) {
    const time = Date.parse(photo.takenAt);
    const key = photo.cameraId;
    let current = open.get(key);
    const spot = spotOf(photo.cameraId);
    if (!current || time - current.last > VISIT_GAP_MS) {
      const visit: Visit = { cameraId: photo.cameraId, start: time, end: time, place: placeOf(photo), counts: {}, bucks: [], dayPart: null, buckPart: null, buckInLight: false, photos: 0 };
      visits.push(visit);
      current = { visit, last: time };
      open.set(key, current);
    }
    current.last = time;
    const v = current.visit;
    v.photos += 1;
    v.end = time;
    if (spot) v.dayPart = lighter(v.dayPart, dayPartAt(time, spot[1], spot[0]));
    const inPhoto: Partial<Record<DeerKind, number>> = {};
    for (const t of tallyOf(photo)) {
      inPhoto[t.kind] = (inPhoto[t.kind] ?? 0) + t.count;
      if (t.buckName && !v.bucks.includes(t.buckName)) v.bucks.push(t.buckName);
    }
    if (spot && (inPhoto.buck ?? 0) > 0) {
      v.buckPart = lighter(v.buckPart, dayPartAt(time, spot[1], spot[0]));
      v.buckInLight ||= inShootingLight(time, spot[1], spot[0]);
    }
    for (const [kind, n] of Object.entries(inPhoto) as [DeerKind, number][]) v.counts[kind] = Math.max(v.counts[kind] ?? 0, n);
  }
  return visits;
}

export const hasDeer = (v: Visit) => DEER.some((k) => (v.counts[k] ?? 0) > 0);
export const hasBuck = (v: Visit) => (v.counts.buck ?? 0) > 0 || v.bucks.length > 0;

// Buck visits with the same buck counted once: a named buck seen again within
// an hour, at any camera, and an unnamed one again at the same camera within
// an hour, join the visit already going. Two different named bucks never join.
export function buckVisitsOf(visits: Visit[]): Visit[] {
  const out: Visit[] = [];
  const open: Visit[] = [];
  for (const v of visits.filter(hasBuck).sort((a, b) => a.start - b.start)) {
    const same = open.findLast((o) => {
      if (v.start - o.end > SAME_BUCK_MS) return false;
      if (v.bucks.some((name) => o.bucks.includes(name))) return true;
      return v.cameraId === o.cameraId && (v.bucks.length === 0 || o.bucks.length === 0);
    });
    if (!same) {
      const copy = { ...v, dayPart: v.buckPart, counts: { ...v.counts }, bucks: [...v.bucks] };
      out.push(copy);
      open.push(copy);
      continue;
    }
    same.end = Math.max(same.end, v.end);
    same.photos += v.photos;
    same.dayPart = lighter(same.dayPart, v.buckPart);
    same.buckInLight ||= v.buckInLight;
    for (const name of v.bucks) if (!same.bucks.includes(name)) same.bucks.push(name);
    for (const [kind, n] of Object.entries(v.counts) as [DeerKind, number][]) same.counts[kind] = Math.max(same.counts[kind] ?? 0, n);
  }
  return out;
}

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
  const buckVisits = buckVisitsOf(deer);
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
      byWeek.set(weekStart(v.start), w);
    }
    for (const v of buckVisits) byWeek.get(weekStart(v.start))!.buckVisits += 1;
    for (let d = new Date(first); d.getTime() <= last; d.setDate(d.getDate() + 7)) {
      const start = weekStart(d.getTime());
      weeks.push({ start, ...(byWeek.get(start) ?? { visits: 0, buckVisits: 0 }) });
    }
  }

  const hours = Array.from({ length: 24 }, () => ({ visits: 0, buckVisits: 0 }));
  for (const v of deer) {
    const h = hours[new Date(v.start).getHours()];
    h.visits += 1;
  }
  for (const v of buckVisits) hours[new Date(v.start).getHours()].buckVisits += 1;

  const placeMap = new Map<string, { place: PhotoPlace; visits: number; buckVisits: number; day: number; known: number; last: number }>();
  for (const v of deer) {
    const key = placeKey(v.place);
    const row = placeMap.get(key) ?? { place: v.place, visits: 0, buckVisits: 0, day: 0, known: 0, last: 0 };
    row.visits += 1;
    if (v.dayPart) {
      row.known += 1;
      if (v.dayPart !== 'night') row.day += 1;
    }
    row.last = Math.max(row.last, v.start);
    placeMap.set(key, row);
  }
  for (const v of buckVisits) placeMap.get(placeKey(v.place))!.buckVisits += 1;
  const places = [...placeMap.entries()]
    .map(([key, r]) => ({ key, place: r.place, visits: r.visits, buckVisits: r.buckVisits, daylight: r.known ? r.day / r.known : null, last: r.last }))
    .sort((a, b) => b.visits - a.visits);

  const buckMap = new Map<string, { visits: number; daylight: number; first: number; last: number; places: Map<string, { place: PhotoPlace; n: number }> }>();
  for (const v of buckVisits) {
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

// ---------- Bucks ----------

// The hunting season a time falls in, named by the year it starts (Aug to Jul).
export function seasonOf(time: number): number {
  const d = new Date(time);
  return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
}

export interface BuckProfile {
  name: string;
  visits: number;
  daylight: number;
  first: number;
  last: number;
  seasons: number[];
  // Visits by hour of the day and by month (0-11).
  hours: number[];
  months: number[];
  // Places he's been seen, most first, with visit counts.
  places: { place: PhotoPlace; visits: number }[];
  // The two-hour stretch he shows up most.
  peakHours: [number, number] | null;
  // His newest photo with an image still on disk.
  photoId: string | null;
}

export interface BuckSummary {
  buckVisits: number;
  namedVisits: number;
  unnamedVisits: number;
  daylightShare: number | null;
  // Bucks and does seen over all visits (each visit's most in one photo), for the ratio.
  bucksSeen: number;
  doesSeen: number;
  // Visits by week, and how many of them had a buck in shooting light.
  weeks: { start: number; visits: number; inLight: number }[];
  peakWeek: number | null;
  // The week with the most in shooting light.
  peakLightWeek: number | null;
  inLight: number;
  hours: number[];
  places: { place: PhotoPlace; visits: number; daylight: number | null; named: string[] }[];
  profiles: BuckProfile[];
  // Seasons with buck visits from September to January, newest first, for rutTiming.
  rutSeasons: number[];
  // The buck visits themselves, for rutTiming by season.
  visits: Visit[];
}

function weekOf(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

// Everything about the bucks in these photos: in general, and each named one.
export function buckSummary(photos: CameraPhoto[], placeOf: (p: CameraPhoto) => PhotoPlace, spotOf: (cameraId: string) => [number, number] | null): BuckSummary {
  const visits = visitsFrom(photos, placeOf, spotOf);
  const buckVisits = buckVisitsOf(visits);
  const day = (v: Visit) => !!v.dayPart && v.dayPart !== 'night';
  const known = buckVisits.filter((v) => v.dayPart);

  const byWeek = new Map<number, { visits: number; inLight: number }>();
  for (const v of buckVisits) {
    const w = byWeek.get(weekOf(v.start)) ?? { visits: 0, inLight: 0 };
    w.visits += 1;
    if (v.buckInLight) w.inLight += 1;
    byWeek.set(weekOf(v.start), w);
  }
  const weeks: BuckSummary['weeks'] = [];
  if (buckVisits.length) {
    const first = weekOf(buckVisits[0].start);
    const last = weekOf(buckVisits[buckVisits.length - 1].start);
    for (let d = new Date(first); d.getTime() <= last; d.setDate(d.getDate() + 7)) weeks.push({ start: weekOf(d.getTime()), ...(byWeek.get(weekOf(d.getTime())) ?? { visits: 0, inLight: 0 }) });
  }
  const most = (key: 'visits' | 'inLight') => {
    const top = weeks.reduce<BuckSummary['weeks'][number] | null>((best, w) => (!best || w[key] > best[key] ? w : best), null);
    return top && top[key] > 0 ? top.start : null;
  };

  const hours = Array.from({ length: 24 }, () => 0);
  for (const v of buckVisits) hours[new Date(v.start).getHours()] += 1;

  const placeKey = (p: PhotoPlace) => `${p.propertyId ?? ''}|${p.sectionId ?? ''}|${p.areaId ?? ''}`;
  const placeMap = new Map<string, { place: PhotoPlace; visits: number; day: number; known: number; named: Set<string> }>();
  for (const v of buckVisits) {
    const row = placeMap.get(placeKey(v.place)) ?? { place: v.place, visits: 0, day: 0, known: 0, named: new Set<string>() };
    row.visits += 1;
    if (v.dayPart) {
      row.known += 1;
      if (day(v)) row.day += 1;
    }
    v.bucks.forEach((b) => row.named.add(b));
    placeMap.set(placeKey(v.place), row);
  }

  // Each named buck.
  const names = [...new Set(buckVisits.flatMap((v) => v.bucks))];
  const profiles: BuckProfile[] = names.map((name) => {
    const his = buckVisits.filter((v) => v.bucks.includes(name));
    const h = Array.from({ length: 24 }, () => 0);
    const m = Array.from({ length: 12 }, () => 0);
    const pl = new Map<string, { place: PhotoPlace; visits: number }>();
    for (const v of his) {
      h[new Date(v.start).getHours()] += 1;
      m[new Date(v.start).getMonth()] += 1;
      const row = pl.get(placeKey(v.place)) ?? { place: v.place, visits: 0 };
      row.visits += 1;
      pl.set(placeKey(v.place), row);
    }
    let peakHours: [number, number] | null = null;
    let best = 0;
    for (let i = 0; i < 24; i++) {
      const two = h[i] + h[(i + 1) % 24];
      if (two > best) {
        best = two;
        peakHours = [i, (i + 2) % 24];
      }
    }
    const withImage = photos
      .filter((p) => !p.imageCleared && tallyOf(p).some((t) => t.buckName === name))
      .sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0];
    return {
      name,
      visits: his.length,
      daylight: his.filter(day).length,
      first: his[0].start,
      last: his[his.length - 1].start,
      seasons: [...new Set(his.map((v) => seasonOf(v.start)))].sort(),
      hours: h,
      months: m,
      places: [...pl.values()].sort((a, b) => b.visits - a.visits),
      peakHours,
      photoId: withImage?.id ?? null,
    };
  });

  let bucksSeen = 0;
  let doesSeen = 0;
  for (const v of visits) {
    bucksSeen += Math.max(v.counts.buck ?? 0, v.bucks.length);
    doesSeen += v.counts.doe ?? 0;
  }

  return {
    buckVisits: buckVisits.length,
    namedVisits: buckVisits.filter((v) => v.bucks.length).length,
    unnamedVisits: buckVisits.filter((v) => !v.bucks.length).length,
    daylightShare: known.length ? known.filter(day).length / known.length : null,
    bucksSeen,
    doesSeen,
    weeks,
    peakWeek: most('visits'),
    peakLightWeek: most('inLight'),
    inLight: buckVisits.filter((v) => v.buckInLight).length,
    hours,
    places: [...placeMap.values()]
      .map((r) => ({ place: r.place, visits: r.visits, daylight: r.known ? r.day / r.known : null, named: [...r.named].sort() }))
      .sort((a, b) => b.visits - a.visits),
    profiles: profiles.sort((a, b) => b.last - a.last || b.visits - a.visits),
    rutSeasons: [...new Set(buckVisits.filter((v) => rutPeriodOf(v.start) !== null).map((v) => seasonOf(v.start)))].sort((a, b) => b - a),
    visits: buckVisits,
  };
}

// ---------- When bucks move, September through January ----------

// Half months from early September to late January, the hunting months.
export const RUT_PERIODS = [
  'Early Sep',
  'Late Sep',
  'Early Oct',
  'Late Oct',
  'Early Nov',
  'Late Nov',
  'Early Dec',
  'Late Dec',
  'Early Jan',
  'Late Jan',
] as const;

// Times of day by the clock, morning first; night wraps past midnight.
export const TIME_BANDS = [
  { label: 'Dawn', hours: '5–8 AM', from: 5, to: 8 },
  { label: 'Morning', hours: '8–11 AM', from: 8, to: 11 },
  { label: 'Midday', hours: '11 AM–2 PM', from: 11, to: 14 },
  { label: 'Afternoon', hours: '2–5 PM', from: 14, to: 17 },
  { label: 'Evening', hours: '5–8 PM', from: 17, to: 20 },
  { label: 'Night', hours: '8 PM–5 AM', from: 20, to: 29 },
] as const;

// Which half month (0 = early September … 9 = late January) a time falls in, or null outside them.
export function rutPeriodOf(time: number): number | null {
  const d = new Date(time);
  const month = d.getMonth();
  const half = d.getDate() <= 15 ? 0 : 1;
  if (month >= 8) return (month - 8) * 2 + half;
  if (month === 0) return 8 + half;
  return null;
}

export function timeBandOf(time: number): number {
  const h = new Date(time).getHours();
  const hour = h < 5 ? h + 24 : h;
  return TIME_BANDS.findIndex((b) => hour >= b.from && hour < b.to);
}

export interface RutTiming {
  // Per half month: buck visits, those with a known sun position, and how many
  // of those were in daylight (day or dawn/dusk twilight).
  periods: { visits: number; known: number; daylight: number }[];
  // Buck visits by time band (rows) and half month (columns).
  grid: number[][];
  // The half month with the most daylight share, among those with enough visits to say.
  bestDaylight: number | null;
}

// Below this many buck visits a half month's daylight share isn't worth ranking.
export const MIN_PERIOD_VISITS = 3;

// When bucks moved from September to January, pooled by calendar date across
// the seasons given (or one season), so "late October" means every late October.
export function rutTiming(buckVisits: Visit[], season: number | null = null): RutTiming {
  const periods = RUT_PERIODS.map(() => ({ visits: 0, known: 0, daylight: 0 }));
  const grid = TIME_BANDS.map(() => RUT_PERIODS.map(() => 0));
  for (const v of buckVisits) {
    if (season !== null && seasonOf(v.start) !== season) continue;
    const p = rutPeriodOf(v.start);
    if (p === null) continue;
    periods[p].visits += 1;
    if (v.dayPart) {
      periods[p].known += 1;
      if (v.dayPart !== 'night') periods[p].daylight += 1;
    }
    grid[timeBandOf(v.start)][p] += 1;
  }
  let bestDaylight: number | null = null;
  periods.forEach((row, i) => {
    if (row.known < MIN_PERIOD_VISITS) return;
    const best = bestDaylight === null ? null : periods[bestDaylight];
    if (!best || row.daylight / row.known > best.daylight / best.known) bestDaylight = i;
  });
  return { periods, grid, bestDaylight };
}
