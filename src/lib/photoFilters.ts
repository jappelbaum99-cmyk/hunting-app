// Trail camera photo filters: when it was taken, the time of day (by where the
// sun was at the camera), and what's in it (tags, named bucks, and people or
// vehicles MegaDetector found).
import { ANIMAL_SCORE, tallyOf } from '@/lib/photos';
import { sunPosition } from '@/lib/thermals';
import type { CameraPhoto, DeerKind } from '@/types/models';

export type WhenFilter = 'any' | '7' | '30' | 'season' | 'dates';
export type DayPart = 'day' | 'twilight' | 'night';
export type ContentFilter = 'buck' | 'doe' | 'fawn' | 'deer' | 'turkey' | 'other' | 'person' | 'vehicle';

export interface PhotoFilters {
  when: WhenFilter;
  // 'YYYY-MM-DD', for when = 'dates' (either may be left empty).
  from: string;
  to: string;
  dayPart: DayPart | 'any';
  // Any of these (none = anything).
  contents: ContentFilter[];
  buckName: string | null;
}

export const NO_FILTERS: PhotoFilters = { when: 'any', from: '', to: '', dayPart: 'any', contents: [], buckName: null };

export const CONTENT_LABELS: Record<ContentFilter, string> = {
  buck: 'Bucks',
  doe: 'Does',
  fawn: 'Fawns',
  deer: 'Any deer',
  turkey: 'Turkeys',
  other: 'Other animals',
  person: 'People',
  vehicle: 'Vehicles',
};

export const DAY_PART_LABELS: Record<DayPart, string> = {
  day: 'Daylight',
  twilight: 'Dawn and dusk',
  night: 'Night',
};

const DAY = 86_400_000;
const DEER: DeerKind[] = ['buck', 'doe', 'fawn', 'unknown'];

export function filtersOn(f: PhotoFilters): number {
  return (f.when !== 'any' ? 1 : 0) + (f.dayPart !== 'any' ? 1 : 0) + f.contents.length + (f.buckName ? 1 : 0);
}

// Dawn and dusk: from civil twilight (sun 6° below the horizon, about half an
// hour before sunrise, when shooting light starts) until the sun is 10° up
// (about an hour after sunrise), and the same in the evening.
export function dayPartAt(time: number, lat: number, lng: number): DayPart {
  const { elevation } = sunPosition(time, lat, lng);
  return elevation < -6 ? 'night' : elevation < 10 ? 'twilight' : 'day';
}

// Shooting light: from half an hour before sunrise to half an hour after
// sunset, so the sun is up now, or will be or was within half an hour.
export function inShootingLight(time: number, lat: number, lng: number): boolean {
  const up = (t: number) => sunPosition(t, lat, lng).elevation > -0.833;
  return up(time) || up(time + 30 * 60_000) || up(time - 30 * 60_000);
}

// The start of this hunting season: September 1 (last year's until August).
function seasonStart(now: number): number {
  const d = new Date(now);
  const year = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return new Date(year, 8, 1).getTime();
}

function dateAt(value: string, endOfDay: boolean): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return endOfDay ? d.getTime() + DAY - 1 : d.getTime();
}

function has(photo: CameraPhoto, what: ContentFilter): boolean {
  const kinds = tallyOf(photo).map((t) => t.kind);
  const kindsAll = kinds.length ? kinds : photo.kinds;
  const found = (label: 'person' | 'vehicle') => (photo.detections ?? []).some((d) => d.label === label && d.score >= ANIMAL_SCORE);
  switch (what) {
    case 'deer':
      return kindsAll.some((k) => DEER.includes(k));
    case 'other':
      return kindsAll.some((k) => k === 'bear' || k === 'other');
    case 'person':
      return found('person') || (photo.ai === 'person' && !found('vehicle'));
    case 'vehicle':
      return found('vehicle');
    default:
      return kindsAll.includes(what);
  }
}

// Whether a photo passes the filters. `spot` is its camera's [lng, lat], for the time of day.
export function photoPasses(photo: CameraPhoto, f: PhotoFilters, spot: [number, number] | null, now: number): boolean {
  const time = Date.parse(photo.takenAt);
  if (f.when === '7' && time < now - 7 * DAY) return false;
  if (f.when === '30' && time < now - 30 * DAY) return false;
  if (f.when === 'season' && time < seasonStart(now)) return false;
  if (f.when === 'dates') {
    const from = dateAt(f.from, false);
    const to = dateAt(f.to, true);
    if (from !== null && time < from) return false;
    if (to !== null && time > to) return false;
  }
  if (f.dayPart !== 'any') {
    if (!spot || dayPartAt(time, spot[1], spot[0]) !== f.dayPart) return false;
  }
  if (f.contents.length && !f.contents.some((c) => has(photo, c))) return false;
  if (f.buckName && !tallyOf(photo).some((t) => t.buckName === f.buckName)) return false;
  return true;
}

// Named bucks tagged in these photos, for the buck picker.
export function namedBucks(photos: CameraPhoto[]): string[] {
  const names = new Set<string>();
  for (const p of photos) for (const t of tallyOf(p)) if (t.buckName) names.add(t.buckName);
  return [...names].sort((a, b) => a.localeCompare(b));
}
