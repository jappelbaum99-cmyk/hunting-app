import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { campWeatherToSend, mainWind, stationDays, stationPressure, stationTeaser, unpackCampWeather, type StationHour, type StationNow } from '@/lib/station';
// @ts-expect-error plain JS from the desktop side
import tempest from '../../electron/tempest.cjs';
import { seaLevel, toHours } from '../../electron/tempestHours.mjs';

const HOUR = 3600;
const NOW = Date.parse('2026-12-20T18:30:00Z') / 1000;
// A Tempest minute reading: [time, lull, avg, gust, direction, interval, mb, C, %, lux, uv, W/m², rain mm, type, km, strikes, volts, minutes]
const row = (t: number, over: Record<number, number | null> = {}) => {
  const r: (number | null)[] = [t, 0, 2, 4, 350, 3, 980, 10, 60, 0, 0, 100, 0, 0, 0, 0, 2.6, 1];
  for (const [i, v] of Object.entries(over)) r[Number(i)] = v;
  return r;
};

describe('Tempest readings to hours', () => {
  it('rolls minutes up by the hour in hub units', () => {
    const t = Math.floor(NOW / HOUR) * HOUR;
    const [a, b, ...rest] = toHours([row(t, { 7: 0, 12: 12.7 }), row(t + 60, { 4: 10, 3: 10, 7: 20, 12: 12.7 }), row(t + HOUR, { 7: null })], 0);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ time: t * 1000, tempF: 50, lowF: 32, highF: 68, windMph: 4.5, gustMph: 22.4, windFromDeg: 0, rainIn: 1, pressureHpa: 980 });
    expect(b.tempF).toBeNull();
  });

  it('raises pressure to sea level', () => {
    // About 1 hPa for every 8 m low down.
    expect(seaLevel(980, 280)).toBeGreaterThan(1012);
    expect(seaLevel(980, 280)).toBeLessThan(1015);
  });
});

describe('Tempest connection', () => {
  let dir: string;
  let calls: URL[];
  let offline: boolean;
  let time: number;
  const make = () =>
    tempest.createTempest({
      settingsFile: () => join(dir, 'tempest.json'),
      weatherDir: () => join(dir, 'weather'),
      encrypt: (s: string) => [...s].reverse().join(''),
      decrypt: (s: string) => [...s].reverse().join(''),
      now: () => time * 1000,
      fetch: async (address: string) => {
        const url = new URL(address);
        calls.push(url);
        if (offline) throw new Error(`failed: ${address}`);
        const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
        if (url.searchParams.get('token') !== 'secret-1') return json({}, 401);
        if (url.pathname.endsWith('/stations'))
          return json({ stations: [{ station_id: 7, name: 'Farm', latitude: 38.5, longitude: -92.5, station_meta: { elevation: 0 }, devices: [{ device_id: 1, device_type: 'HB', serial_number: 'HB-1' }, { device_id: 2, device_type: 'ST', serial_number: 'ST-1' }] }] });
        const [from, to] = [Number(url.searchParams.get('time_start')), Number(url.searchParams.get('time_end'))];
        const obs = [];
        for (let t = Math.ceil(from / 1800) * 1800; t <= to; t += 1800) obs.push(row(t));
        return json({ type: 'obs_st', obs });
      },
    });
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tempest-'));
    calls = [];
    offline = false;
    time = NOW;
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('keeps the token to itself', async () => {
    const t = make();
    await expect(t.connect('wrong')).rejects.toThrow("didn't accept");
    expect(await t.status()).toBeNull();
    const info = await t.connect(' secret-1 ');
    expect(info).toEqual({ stationId: 7, name: 'Farm', lat: 38.5, lng: -92.5, stations: [{ stationId: 7, name: 'Farm' }] });
    expect(await readFile(join(dir, 'tempest.json'), 'utf8')).not.toContain('secret-1');
    offline = true;
    const error: Error = await t.latest().catch((e: Error) => e);
    expect(error.message).toContain("Couldn't reach");
    expect(error.message).not.toContain('secret-1');
  });

  it('saves 90 days at first, then only what is new, and keeps it after disconnecting', async () => {
    const t = make();
    await t.connect('secret-1');
    calls = [];
    await Promise.all([t.sync(), t.sync()]);
    expect(calls.length).toBe(19);
    for (const c of calls) expect(Number(c.searchParams.get('time_end')) - Number(c.searchParams.get('time_start'))).toBeLessThanOrEqual(5 * 24 * HOUR);
    const hours: StationHour[] = await t.history((NOW - 90 * 24 * HOUR) * 1000, NOW * 1000);
    expect(new Set(hours.map((h) => h.time)).size).toBe(hours.length);
    expect(hours.length).toBe(90 * 24);

    // Closed for ten days: the gap is filled.
    time = NOW + 10 * 24 * HOUR;
    calls = [];
    await t.sync();
    expect(calls.length).toBe(3);
    expect((await t.history(NOW * 1000, time * 1000)).length).toBe(240);

    await t.disconnect();
    expect(await t.status()).toBeNull();
    expect((await readdir(join(dir, 'weather'))).some((f) => /tempest-7-2026\.json/.test(f))).toBe(true);
  });

  it('fills in where the station is for a hub connected before that was kept', async () => {
    const t = make();
    await t.connect('secret-1');
    const file = join(dir, 'tempest.json');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    delete saved.lat;
    delete saved.lng;
    await writeFile(file, JSON.stringify(saved));
    offline = true;
    expect(await t.status()).toMatchObject({ name: 'Farm', lat: null });
    offline = false;
    expect(await t.status()).toMatchObject({ name: 'Farm', lat: 38.5, lng: -92.5 });
    calls = [];
    await t.status();
    expect(calls.length).toBe(0);
  });

  it('picks up where it stopped when the internet drops', async () => {
    const t = make();
    await t.connect('secret-1');
    await t.sync();
    offline = true;
    time += 6 * HOUR;
    await expect(t.sync()).rejects.toThrow("Couldn't reach");
    offline = false;
    await t.sync();
    expect((await t.history(NOW * 1000, time * 1000)).length).toBe(6);
  });
});

describe('Station summaries', () => {
  const hour = (time: number, over: Partial<StationHour> = {}): StationHour => ({ time, tempF: 40, lowF: 38, highF: 42, windMph: 5, gustMph: 9, windFromDeg: 350, humidity: 60, pressureHpa: 1015, rainIn: 0.1, sunWm2: 0, strikes: 0, ...over });
  const now: StationNow = { time: NOW * 1000, tempF: 41.4, feelsF: 38, dewF: 30, humidity: 60, windMph: 8.2, gustMph: 12, windFromDeg: 315, pressureHpa: 1012, rainTodayIn: 0, rainHourIn: 0, uv: 0, sunWm2: 0, strikes3h: 0 };

  it('averages wind around north, and rolls up days', () => {
    expect(Math.round(mainWind([hour(0), hour(0, { windFromDeg: 10 })])!) % 360).toBe(0);
    expect(mainWind([hour(0, { windMph: 0 })])).toBeNull();
    const noon = new Date(2026, 11, 20, 12).getTime();
    const days = stationDays([hour(noon - 86_400_000, { lowF: null }), hour(noon), hour(noon + 3600_000, { lowF: 20 })]);
    expect(days.map((d) => [d.lowF, d.highF, d.rainIn])).toEqual([[20, 42, 0.2], [null, 42, 0.1]]);
  });

  it('sends the camp a reading at most every 15 minutes, whichever hub it comes from', () => {
    const info = { stationId: 7, name: 'Farm', stations: [] };
    const minutes = (n: number) => ({ ...now, time: now.time + n * 60_000 });
    const hours = [hour(now.time - 30 * 3600_000), hour(now.time - 2 * 3600_000)];
    const first = campWeatherToSend(info, now, hours, null, now.time)!;
    expect(first.hours.length).toBe(1);
    expect(unpackCampWeather(JSON.stringify(first))).toEqual(first);
    expect(campWeatherToSend(info, minutes(10), hours, first, minutes(10).time)).toBeNull();
    expect(campWeatherToSend(info, minutes(15), hours, first, minutes(15).time)).not.toBeNull();
    // Not a stale reading, and not over another station that's still sending.
    expect(campWeatherToSend(info, now, hours, null, minutes(40).time)).toBeNull();
    const other = { ...info, stationId: 8 };
    expect(campWeatherToSend(other, minutes(20), hours, first, minutes(20).time)).toBeNull();
    expect(campWeatherToSend(other, minutes(61), hours, first, minutes(61).time)).not.toBeNull();
    expect(unpackCampWeather('nonsense')).toBeNull();
  });

  it('gives the pressure trend and the card line', () => {
    expect(stationPressure(now, [hour(now.time - 3 * HOUR * 1000 - 1000)])?.trend).toBe('falling');
    expect(stationPressure(now, [])?.trend).toBeNull();
    const info = { stationId: 7, name: 'Farm', stations: [] };
    expect(stationTeaser(info, now, now.time)).toBe('41° · NW 8 mph');
    expect(stationTeaser(info, now, now.time + 3 * 3600_000)).toBe('Last reading 3 hours ago');
  });
});
