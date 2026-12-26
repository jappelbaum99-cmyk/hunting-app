import { describe, expect, it } from 'vitest';

import { scoreWindow, summarizeCameras } from '@/lib/deerActivity';
import { reportWeather, withMeasured } from '@/lib/reports';
import { campWeatherToSend, stationPin, type StationHour, type StationNow } from '@/lib/station';
import { comparePairs, hourlyLines, localForecast, measuredDuring, nearStation, summarize, tempContest } from '@/lib/stationCompare';
import type { Forecast, ForecastHour } from '@/lib/weather';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const START = new Date(2026, 11, 1).getTime();
const NOW = START + 20 * DAY + 10 * HOUR;

const hour = (time: number, tempF: number, more: Partial<StationHour> = {}): StationHour => ({ time, tempF, lowF: tempF - 1, highF: tempF + 1, windMph: 4, gustMph: 9, windFromDeg: 350, humidity: 60, pressureHpa: 1015, rainIn: 0, sunWm2: 0, strikes: 0, ...more });
const model = (time: number, tempF: number, more: Partial<ForecastHour> = {}): ForecastHour => ({ time, tempF, windMph: 10, gustMph: 18, windFromDeg: 10, precipChance: 0, precipIn: 0, humidity: 60, cloudCover: 0, pressureHpa: 1015, ...more });
const range = (from: number, to: number) => Array.from({ length: Math.round((to - from) / HOUR) }, (_, i) => from + i * HOUR);
const wave = (time: number) => 40 + 10 * Math.sin(((new Date(time).getHours() - 9) / 24) * 2 * Math.PI);
const forecast = (hours: ForecastHour[]): Forecast => ({ fetchedAt: NOW, lat: 38, lng: -92, hours, days: [] });

// Open-Meteo is 6 degrees too warm before 8 AM and right after that.
const off = (time: number) => (new Date(time).getHours() < 8 ? 6 : 0);
const past = forecast(range(START, NOW + DAY).map((t) => model(t, wave(t) + off(t))));
// The station's hours are averages; halves on both sides of a moment give it back.
const flat = range(START, NOW + HOUR).map((t) => hour(t, 30));

describe('The station beside Open-Meteo', () => {
  it('lines up rain and gusts with the hour before, and skips the hour still going', () => {
    const hours = [hour(START, 30, { rainIn: 0.2, gustMph: 21 }), hour(START + HOUR, 32), hour(START + 2 * HOUR, 34)];
    const [only, ...rest] = comparePairs(hours, forecast(range(START, START + 4 * HOUR).map((t) => model(t, 33))), START, START + 2 * HOUR);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ time: START + HOUR, station: { tempF: 31, rainIn: 0.2, gustMph: 21 } });
  });

  it('sums up how far apart they were', () => {
    const s = summarize(comparePairs(flat, forecast(range(START, NOW).map((t) => model(t, t === START + 5 * HOUR ? 45 : 33, { precipIn: 0.01 }))), START, NOW))!;
    expect(s.temp!.station).toBe(30);
    expect(s.low).toEqual({ station: 30, model: 33 });
    expect(s.biggest).toEqual({ time: START + 5 * HOUR, diff: -15 });
    expect(s.wind).toEqual({ station: 4, model: 10 });
    // 350 and 10 degrees are both about north.
    expect(s.sameWind).toBe(1);
    expect(s.rain.station).toBe(0);
    expect(s.rain.model).toBeGreaterThan(4);
    expect(summarize([])).toBeNull();
  });

  it('corrects the forecast by time of day, only with enough days', () => {
    const pairsWave = range(START, NOW + HOUR).map((t) => hour(t, wave(t)));
    const local = localForecast(past, pairsWave, past, NOW)!;
    const at = (time: number) => local.hours.find((h) => h.time === time)!.tempF - past.hours.find((h) => h.time === time)!.tempF;
    const tomorrow = START + 21 * DAY;
    expect(at(tomorrow + 5 * HOUR)).toBeLessThan(-4);
    expect(Math.abs(at(tomorrow + 2 * HOUR) + 6)).toBeLessThan(1.5);
    expect(Math.abs(at(START + 20 * DAY + 15 * HOUR))).toBeLessThan(1);
    // Wind isn't touched.
    expect(local.hours.at(-1)!.windMph).toBe(10);
    expect(localForecast(past, pairsWave.filter((h) => h.time > NOW - 3 * DAY), past, NOW)).toBeNull();
  });

  it('switches to Tempest only after two weeks of coming closer than the corrected forecast', () => {
    // The public weather is always 15 too warm, which the correction learns; its day-ahead word is a further `slip` out.
    const steady = forecast(range(START - 8 * DAY, NOW + 5 * DAY).map((t) => model(t, 45)));
    const real = range(START - 8 * DAY, NOW + HOUR).map((t) => hour(t, 30));
    const log = (from: number, tempest: number, slip: number) => range(from, NOW).map((time) => ({ time, madeAt: time - DAY, tempest: { tempF: 30 + tempest, windMph: null, rainIn: null }, model: { tempF: 45 + slip, windMph: null, rainIn: null } }));
    const contest = (from: number, tempest: number, slip: number) => tempContest(log(from, tempest, slip), real, steady, NOW)!;
    const won = contest(NOW - 15 * DAY, 1, 3);
    expect(won.tempest).toBeCloseTo(1);
    expect(won.corrected).toBeCloseTo(3);
    expect(won.useTempest).toBe(true);
    // Not yet long enough, only barely closer, or not closer than the corrected one (though far closer than the raw one).
    expect(contest(NOW - 10 * DAY, 1, 3).useTempest).toBe(false);
    expect(contest(NOW - 15 * DAY, 2.9, 3).useTempest).toBe(false);
    expect(contest(NOW - 15 * DAY, 4, 0).useTempest).toBe(false);
    expect(tempContest([], real, steady, NOW)).toBeNull();

    const tempest = { stationId: 7, fetchedAt: NOW, hours: range(NOW, NOW + 5 * DAY).map((time) => ({ time, tempF: 22, windMph: 1, gustMph: 2, windFromDeg: 90, rainIn: 1, rainChance: 90 })) };
    const local = localForecast(steady, real, steady, NOW, tempest)!;
    const at = (time: number) => local.hours.find((h) => h.time === time)!;
    expect(local.tempestTemps).toBe(true);
    expect(at(NOW - DAY).tempF).toBe(30);
    expect(at(NOW + DAY)).toMatchObject({ tempF: 22, windMph: 10, windFromDeg: 10, precipIn: 0, precipChance: 0 });
    // Past three days it's the corrected public weather again, as it is with an old Tempest forecast.
    expect(at(NOW + 4 * DAY).tempF).toBe(30);
    expect(localForecast(steady, real, steady, NOW, { ...tempest, fetchedAt: NOW - 5 * HOUR })!.tempestTemps).toBe(false);
  });

  it('a steady error in Open-Meteo does not look like a cold front', () => {
    const steady = forecast(range(START, NOW + 2 * DAY).map((t) => model(t, 45)));
    const local = localForecast(steady, flat, steady, NOW)!;
    const sit = { id: 'x-pm', label: 'Evening', start: NOW + 5 * HOUR, end: NOW + 8 * HOUR, peak: NOW + 7 * HOUR };
    const input = { forecast: steady, sits: [sit], cameras: summarizeCameras([], new Set<string>(), NOW), reports: [], rutPeak: '11-15', now: NOW, useLocal: false };
    const plain = scoreWindow(input, sit);
    const measured = scoreWindow({ ...input, local }, sit);
    expect(measured.score).toBe(plain.score);
    expect(measured.parts.find((p) => p.part === 'temperature')!.why).toContain('(30°F). Uses your weather station.');
  });

  it('adds what the station measured to a hunt, keeping the internet wind', () => {
    const hours = [hour(START, 28, { pressureHpa: 1010 }), hour(START + 3 * HOUR, 30), hour(START + 4 * HOUR, 36, { rainIn: 0.05, gustMph: 15 }), hour(START + 5 * HOUR, 50)];
    const m = measuredDuring(hours, START + 3.5 * HOUR, START + 4.5 * HOUR)!;
    const w = withMeasured(reportWeather(model(START, 40), { inHg: 29, changeInHg: 0, trend: 'steady' }), 'Farm', m);
    expect(w).toMatchObject({ tempF: 30, windMph: 10, windFromDeg: 10, pressureInHg: 29.97, pressureTrend: 'rising', station: { lowF: 29, highF: 37, gustMph: 15, rainIn: 0.05, windMph: 4 } });
    expect(measuredDuring(hours, START + 12 * HOUR, START + 13 * HOUR)).toBeNull();
  });

  it('counts only a station within 5 miles, and shares only about where it is', () => {
    const info = { stationId: 7, name: 'Farm', lat: 38.12345, lng: -92.54321, stations: [] };
    expect(nearStation(info, -92.5, 38.1)).toBe(true);
    expect(nearStation(info, -92.0, 38.1)).toBe(false);
    expect(nearStation({ lat: null, lng: null }, 0, 0)).toBe(false);
    const now: StationNow = { time: NOW, tempF: 35.6, feelsF: null, dewF: null, humidity: null, windMph: null, gustMph: null, windFromDeg: null, pressureHpa: null, rainTodayIn: 0.1, rainHourIn: 0.04, uv: null, sunWm2: null, strikes3h: 0 };
    const sent = JSON.stringify(campWeatherToSend(info, now, [], null, NOW));
    expect(JSON.parse(sent).near).toEqual({ lat: 38.12, lng: -92.54 });
    expect(sent).not.toContain('38.123');
    expect(stationPin(info, now, NOW)).toMatchObject({ temp: '36°F', rain: 'Rain today 0.10 in, 0.04 in the last hour' });
    expect(stationPin({ ...info, lat: null }, now, NOW)).toBeNull();
  });
});

describe('Lines drawn with the station', () => {
  it("averages the public weather across the station's hour, and takes that hour's rain", () => {
    const t = new Date(2026, 11, 20, 8).getTime();
    const at = (time: number, tempF: number, precipIn: number) => ({ time, tempF, windMph: 4, gustMph: 0, windFromDeg: 0, precipChance: 0, precipIn, humidity: 0, cloudCover: 0, pressureHpa: 1000 });
    const forecast = { fetchedAt: 0, lat: 0, lng: 0, days: [], hours: [at(t, 40, 0.5), at(t + 3600_000, 44, 0.1)] };
    const rows = hourlyLines([], forecast, null, t, t + 3600_000);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ station: null, usual: null, model: { tempF: 42, rainIn: 0.1 } });
    // No next hour to average with.
    expect(rows[1].model).toBeNull();
  });
});
