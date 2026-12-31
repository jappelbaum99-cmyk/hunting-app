import { describe, expect, it } from 'vitest';

import { reachInto } from '@/lib/scentReach';
import { slopeTimesNote, sunPosition, thermalAt, thermalDay, thermalRating, traceThermalPath, withThermals, type ElevationAt, type Terrain, type ThermalState } from '@/lib/thermals';
import type { Forecast } from '@/lib/weather';

const LAT = 38.6;
const LNG = -92.17;
const MIN = 60_000;
const HOUR = 60 * MIN;
const M_LNG = 111_320 * Math.cos((LAT * Math.PI) / 180);
const M_LAT = 110_540;

// Three clear November days (UTC hours), sunshine averaged over the hour before, as Open-Meteo gives it.
function clearDays(windMph = 2, windFromDeg = 270): Forecast {
  const from = Date.UTC(2026, 10, 9, 6);
  const sunAt = (t: number) => Math.max(0, Math.sin((sunPosition(t, LAT, LNG).elevation * Math.PI) / 180));
  const hours = Array.from({ length: 73 }, (_, i) => {
    const time = from + i * HOUR;
    const mean = [5, 15, 25, 35, 45, 55].reduce((sum, m) => sum + sunAt(time - m * MIN), 0) / 6;
    const total = 990 * mean ** 1.15;
    return { time, tempF: 40, windMph, gustMph: windMph, windFromDeg, precipChance: 0, precipIn: 0, humidity: 60, cloudCover: 0, pressureHpa: 1015, sunWm2: total, directWm2: total * 0.82, diffuseWm2: total * 0.18 };
  });
  const days = [0, 1, 2].map((n) => {
    const noon = from + n * 24 * HOUR + 12 * HOUR;
    let sunrise = noon;
    let sunset = noon;
    while (sunPosition(sunrise, LAT, LNG).elevation > -0.833) sunrise -= MIN;
    while (sunPosition(sunset, LAT, LNG).elevation > -0.833) sunset += MIN;
    return { date: `2026-11-${9 + n}`, sunrise, sunset };
  });
  return { fetchedAt: from, lat: LAT, lng: LNG, grid: { lat: LAT, lng: LNG }, hours, days } as Forecast;
}

const facing = (deg: number, slope = 0.2): Terrain => ({ slope, facingDeg: deg });
// A hillside dropping to the east, `slope` meters a meter.
const eastSlope = (slope: number): ElevationAt => (lng) => 300 - (lng - LNG) * M_LNG * slope;
const state = (phase: ThermalState['phase'], pull: number, windMph: number): ThermalState => ({ phase, pull, windMph, strength: 'moderate', drive: pull, sunWm2: 0, nextChange: null, nextPhase: null });
const stand = { stand: { lng: LNG, lat: LAT }, rating: 'good', reason: '' };
const square = (eastM: number, northM: number, half: number) => ({
  type: 'Polygon' as const,
  coordinates: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => [LNG + (eastM + x * half) / M_LNG, LAT + (northM + y * half) / M_LAT])],
});

describe('When thermals turn', () => {
  const f = clearDays();
  const day = f.days[1];

  it('turns about when How it Works says on flat ground', () => {
    const d = thermalDay(f, day.sunrise + 3 * HOUR, null)!;
    const up = (d.rise! - day.sunrise) / MIN;
    const down = (day.sunset - d.fall!) / MIN;
    expect(up).toBeGreaterThan(70);
    expect(up).toBeLessThan(110);
    expect(down).toBeGreaterThan(60);
    expect(down).toBeLessThan(90);
    expect(thermalAt(f, day.sunset - 45 * MIN)!.phase).toBe('falling');
  });

  it('warms east slopes first and holds west slopes latest', () => {
    const at = (deg: number) => thermalDay(f, day.sunrise + 3 * HOUR, facing(deg))!;
    expect(at(90).rise!).toBeLessThan(at(270).rise!);
    expect(at(90).fall!).toBeLessThan(at(270).fall!);
  });

  it('gives the same times in the note and the bar, all night long', () => {
    const south = facing(180);
    const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    for (let t = f.days[0].sunset; t < day.sunset; t += 30 * MIN) {
      const d = thermalDay(f, t, south)!;
      expect(slopeTimesNote(f, t, south)).toBe(` South-facing slope: rising here ${clock(d.rise!)} to ${clock(d.fall!)}.`);
    }
  });
});

describe('Where thermals carry scent', () => {
  const night = clearDays().days[1].sunset + 2 * HOUR;

  it('drains down the slope', () => {
    const path = traceThermalPath([LNG, LAT], state('falling', 0.9, 2), 270, eastSlope(0.15))!;
    expect(path.points.at(-1)![0]).toBeGreaterThan(LNG);
    expect(path.dropM).toBeLessThan(-20);
  });

  it('rates by the whole band of scent, not just its middle', () => {
    const rate = (northM: number) => withThermals([stand], clearDays(), night, eastSlope(0.15), reachInto([{ name: 'Thicket', geometry: square(200, northM, 4) }]))[0];
    expect(rate(0).rating).toBe('bad');
    expect(rate(14).rating).toBe('bad');
    expect(rate(24).rating).toBe('ok');
    expect(rate(24).reason).toMatch(/close to Thicket/);
    expect(rate(80).rating).toBe('good');
  });

  it("doesn't call pooling scent good", () => {
    const [flat] = withThermals([stand], clearDays(), night, () => 300, reachInto([]));
    expect(flat.thermal!.rating).toBe('pool');
    expect(flat.thermal!.reason).toMatch(/pool right around the stand/);
    expect(thermalRating('falling', 0.1, { into: [], near: [] }, null)).toBe('weak');
  });

  it('says the wind leads when it blows up against falling air', () => {
    // Wind from the east, straight up the slope the thermals would drain down.
    const [r] = withThermals([stand], clearDays(12, 90), night, eastSlope(0.15), reachInto([]));
    expect(r.thermal!.reason).toMatch(/wind outweighs/);
    expect(r.thermal!.rating).toBe('weak');
    expect(r.thermal!.path).toBeNull();
  });
});
