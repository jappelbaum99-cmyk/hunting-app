import { describe, expect, it } from 'vitest';

import { activityOf, buckSummary, rutPeriodOf, rutTiming, timeBandOf, visitsFrom } from '@/lib/photoActivity';
import { NO_FILTERS, photoPasses } from '@/lib/photoFilters';
import { cameraPlaceAt, placeLabel, placeOf, type Places } from '@/lib/photoPlaces';
import { doeOnlyToClear, doeOnlyUndated, findMissingPhotos } from '@/lib/photos';
import { area, LAT, LNG, marker, P, photo, place } from '@/test/helpers';

const NOW = Date.parse('2026-12-06T12:00:00');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const spot = () => [LNG, LAT] as [number, number];

describe('Doe-only photo cleanup', () => {
  const list = [
    photo('doe8', '2026-11-10T07:00:00', [{ kind: 'doe', count: 2 }], { reviewedAt: daysAgo(8) }),
    photo('doe3', '2026-11-10T07:00:00', [{ kind: 'doe', count: 1 }], { reviewedAt: daysAgo(3) }),
    photo('withBuck', '2026-11-10T07:00:00', [{ kind: 'buck', count: 1 }, { kind: 'doe', count: 2 }], { reviewedAt: daysAgo(20) }),
    photo('named', '2026-11-10T07:00:00', [{ kind: 'buck', count: 1, buckName: 'Big 8' }], { reviewedAt: daysAgo(20) }),
    photo('kept', '2026-11-10T07:00:00', [{ kind: 'fawn', count: 1 }], { reviewedAt: daysAgo(20), keep: true }),
    photo('turkey', '2026-11-10T07:00:00', [{ kind: 'turkey', count: 4 }], { reviewedAt: daysAgo(20) }),
    photo('old', '2026-11-10T07:00:00', [{ kind: 'doe', count: 3 }]),
    photo('cleared', '2026-11-10T07:00:00', [{ kind: 'doe', count: 1 }], { reviewedAt: daysAgo(20), imageCleared: daysAgo(10) }),
  ];

  it('clears only doe and fawn photos reviewed a week ago, never bucks or kept ones', () => {
    expect(doeOnlyToClear(list, 7, NOW).map((p) => p.id)).toEqual(['doe8']);
  });

  it('dates older doe photos instead of clearing them at once', () => {
    expect(doeOnlyUndated(list).map((p) => p.id)).toEqual(['old']);
  });

  it('clears nothing when turned off', () => {
    expect(doeOnlyToClear(list, 0, NOW)).toEqual([]);
  });
});

describe('Camera location history', () => {
  const places: Places = {
    properties: [],
    sections: [],
    areas: [area('creek', [[-100, -100], [100, -100], [100, 100], [-100, 100]]), area('ridge', [[900, 900], [1100, 900], [1100, 1100], [900, 1100]])],
  };
  const [creekLng, creekLat] = P(0, 0);
  const [ridgeLng, ridgeLat] = P(1000, 1000);
  // Moved from the creek to the ridge on Nov 20, and since removed.
  const cam = marker('cam', 'camera', ridgeLng, ridgeLat, { deletedAt: '2026-12-01T00:00:00Z', locations: [{ lat: creekLat, lng: creekLng, photoPlace: null, until: '2026-11-20T00:00:00Z' }] });

  it('places photos where the camera was when they were taken', () => {
    expect(placeLabel(places, cameraPlaceAt(places, cam, Date.parse('2026-11-10T07:00:00')))).toMatch(/creek/);
    expect(placeLabel(places, cameraPlaceAt(places, cam, Date.parse('2026-11-25T07:00:00')))).toMatch(/ridge/);
  });

  it('keeps a removed camera\'s photos in place', () => {
    const p = photo('p', '2026-11-10T07:00:00', [{ kind: 'doe', count: 1 }]);
    expect(placeLabel(places, placeOf(p, places, [cam]))).toMatch(/creek/);
  });
});

describe('Activity and bucks', () => {
  const at = (t: string, tally: Parameters<typeof photo>[2], cam = 'c1', areaId = 'a1') => photo(t, t, tally, { cameraId: cam, place: place(areaId) });
  const list = [
    at('2025-11-08T07:10:00', [{ kind: 'buck', count: 1, buckName: 'Big 8' }]),
    at('2026-11-05T06:40:00', [{ kind: 'buck', count: 1, buckName: 'Big 8' }]),
    at('2026-11-05T06:55:00', [{ kind: 'buck', count: 1, buckName: 'Big 8' }, { kind: 'doe', count: 2 }]),
    at('2026-11-12T23:30:00', [{ kind: 'buck', count: 1 }], 'c2', 'a2'),
    at('2026-11-13T17:20:00', [{ kind: 'buck', count: 1, buckName: 'Split G2' }], 'c2', 'a2'),
    at('2026-11-14T08:00:00', [{ kind: 'doe', count: 4 }]),
  ];

  it('counts photos from one camera within 30 minutes as one visit, with the most seen', () => {
    const visits = visitsFrom(list, (p) => p.place!, spot);
    expect(visits).toHaveLength(5);
    const morning = visits.find((v) => new Date(v.start).getFullYear() === 2026 && v.bucks.includes('Big 8'))!;
    expect(morning.photos).toBe(2);
    expect(morning.counts.doe).toBe(2);
    expect(activityOf(visits).counts.doe).toBe(6);
  });

  it('counts the same buck once', () => {
    const buck = (t: string, name?: string, cam = 'c1') => at(t, [{ kind: 'buck', count: 1, ...(name ? { buckName: name } : {}) }], cam, cam === 'c1' ? 'a1' : 'a2');
    const count = (photos: ReturnType<typeof buck>[]) => buckSummary(photos, (p) => p.place!, spot).buckVisits;
    // Back in front of the camera 50 minutes later.
    expect(count([buck('2026-11-05T06:40:00'), buck('2026-11-05T07:30:00')])).toBe(1);
    expect(count([buck('2026-11-05T06:40:00'), buck('2026-11-05T08:10:00')])).toBe(2);
    // A named buck walking past a second camera.
    expect(count([buck('2026-11-05T06:40:00', 'Big 8'), buck('2026-11-05T06:50:00', 'Big 8', 'c2')])).toBe(1);
    // Unnamed ones at two cameras can't be told to be the same.
    expect(count([buck('2026-11-05T06:40:00'), buck('2026-11-05T06:50:00', undefined, 'c2')])).toBe(2);
    // Two different named bucks stay two.
    expect(count([buck('2026-11-05T06:00:00', 'Big 8'), buck('2026-11-05T06:45:00', 'Split G2')])).toBe(2);
  });

  it('counts bucks in shooting light by week', () => {
    const buck = (t: string) => at(t, [{ kind: 'buck', count: 1 }]);
    // Around 6:40 AM sunrise and 5:00 PM sunset (Central) in early November.
    const s = buckSummary([buck('2026-11-03T06:25:00-06:00'), buck('2026-11-04T05:30:00-06:00'), buck('2026-11-05T17:20:00-06:00'), buck('2026-11-12T19:00:00-06:00')], (p) => p.place!, spot);
    expect(s.inLight).toBe(2);
    expect(s.weeks.map((w) => [w.visits, w.inLight])).toEqual([[3, 2], [1, 0]]);
    expect(s.peakLightWeek).toBe(s.weeks[0].start);
  });

  it('builds buck profiles across seasons', () => {
    const s = buckSummary(list, (p) => p.place!, spot);
    expect(s.buckVisits).toBe(4);
    expect(s.unnamedVisits).toBe(1);
    const big8 = s.profiles.find((b) => b.name === 'Big 8')!;
    expect(big8.visits).toBe(2);
    expect(big8.seasons).toEqual([2025, 2026]);
    expect(big8.peakHours?.[0]).toBe(6);
  });

  it('sorts buck visits into half months, September to January, and times of day', () => {
    expect(rutPeriodOf(new Date('2026-09-15T12:00:00').getTime())).toBe(0);
    expect(rutPeriodOf(new Date('2026-10-16T12:00:00').getTime())).toBe(3);
    expect(rutPeriodOf(new Date('2027-01-31T12:00:00').getTime())).toBe(9);
    expect(rutPeriodOf(new Date('2027-02-01T12:00:00').getTime())).toBeNull();
    expect(timeBandOf(new Date('2026-11-05T06:40:00').getTime())).toBe(0);
    expect(timeBandOf(new Date('2026-11-05T23:30:00').getTime())).toBe(5);
    expect(timeBandOf(new Date('2026-11-05T03:00:00').getTime())).toBe(5);
  });

  it('finds the half month bucks moved most in daylight', () => {
    // Late October: three of four in daylight. Early November: one of three.
    const timed = [
      at('2026-10-20T07:30:00', [{ kind: 'buck', count: 1 }]),
      at('2026-10-22T08:30:00', [{ kind: 'buck', count: 1 }]),
      at('2026-10-25T17:00:00', [{ kind: 'buck', count: 1 }]),
      at('2026-10-28T23:00:00', [{ kind: 'buck', count: 1 }]),
      at('2026-11-02T08:00:00', [{ kind: 'buck', count: 1 }]),
      at('2026-11-04T01:00:00', [{ kind: 'buck', count: 1 }]),
      at('2026-11-06T22:00:00', [{ kind: 'buck', count: 1 }]),
    ];
    const s = buckSummary(timed, (p) => p.place!, spot);
    const t = rutTiming(s.visits);
    expect(t.periods[3]).toEqual({ visits: 4, known: 4, daylight: 3 });
    expect(t.periods[4]).toEqual({ visits: 3, known: 3, daylight: 1 });
    expect(t.bestDaylight).toBe(3);
    expect(t.grid[5][4]).toBe(2);
    expect(rutTiming(s.visits, 2025).periods[3].visits).toBe(0);
    expect(s.rutSeasons).toEqual([2026]);
  });
});

describe('Photo filters', () => {
  const p = photo('p', '2026-12-02T12:00:00', [{ kind: 'buck', count: 1, buckName: 'Big 8' }]);
  it('filters by when, time of day, what\'s in it and named buck', () => {
    expect(photoPasses(p, { ...NO_FILTERS, when: '7' }, spot(), NOW)).toBe(true);
    expect(photoPasses(p, { ...NO_FILTERS, dayPart: 'night' }, spot(), NOW)).toBe(false);
    expect(photoPasses(p, { ...NO_FILTERS, contents: ['doe'] }, spot(), NOW)).toBe(false);
    expect(photoPasses(p, { ...NO_FILTERS, contents: ['deer'] }, spot(), NOW)).toBe(true);
    expect(photoPasses(p, { ...NO_FILTERS, buckName: 'Big 8' }, spot(), NOW)).toBe(true);
  });
});

describe('Finding missing photos', () => {
  const T = '2026-10-26T14:57:00.000Z';
  const folder = (id: string) => ({ rocky: 'Rocky Top', road: 'Longview Road' })[id] ?? null;

  it('points a record at the file with its name that no other photo claims', () => {
    const lost = photo('a', T, [], { cameraId: 'rocky', file: 'Possum Trot/Rocky Top/2026-10/2026-10-26_095700.jpg' });
    const fine = photo('b', T, [], { cameraId: 'road', file: 'Possum Trot/High Longview Timber/Longview Road/2026-04/2026-04-14_231500.jpg' });
    const files = [fine.file, 'Possum Trot/High Longview Timber/Rocky Top/2026-10/2026-10-26_095700.jpg'];
    const fixed = findMissingPhotos([lost, fine], files, folder);
    expect(fixed.map((p) => [p.id, p.file])).toEqual([['a', files[1]]]);
  });

  it("uses the camera's folder when two files share a name, and never takes another photo's file", () => {
    const name = '2026-10-26_095700.jpg';
    const lost = photo('a', T, [], { cameraId: 'rocky', file: `Old/Rocky Top/2026-10/${name}` });
    const other = photo('b', T, [], { cameraId: 'road', file: `P/Longview Road/2026-10/${name}` });
    const files = [other.file, `P/Spare/2026-10/${name}`, `P/Rocky Top/2026-10/${name}`];
    expect(findMissingPhotos([lost, other], files, folder).map((p) => p.file)).toEqual([`P/Rocky Top/2026-10/${name}`]);
    // Without a file in its camera's folder, a name shared by two files isn't guessed.
    expect(findMissingPhotos([lost, other], files.slice(0, 2).concat(`P/Hogs/2026-10/${name}`), folder)).toEqual([]);
  });
});
