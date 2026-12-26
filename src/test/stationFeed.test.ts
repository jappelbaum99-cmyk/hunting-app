import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addToHistory, feedGaps, fetchFeedForecast, fetchFeedHours, fetchFeedNow, weatherAddress, type FeedHistory } from '@/lib/stationFeed';

const HOUR = 3600;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-20T18:20:00Z') / 1000;
const ADDRESS = 'https://fenceline-weather.farm.workers.dev';
const env = { TEMPEST_TOKEN: 'secret-1' };

// The real Cloudflare program between the phone's code and a pretend Tempest.
describe('Weather through the Cloudflare program', () => {
  let toTempest: URL[];
  let worker: { fetch(request: Request, env: object): Promise<Response> };
  let settings: object;
  let busy: number;
  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW * 1000, toFake: ['Date'] });
    vi.resetModules();
    // @ts-expect-error plain JS that's pasted into Cloudflare
    worker = (await import('../../cloudflare/weather-worker.js')).default;
    toTempest = [];
    settings = env;
    busy = 0;
    vi.stubGlobal('fetch', async (address: string, options?: RequestInit) => {
      if (address.startsWith(ADDRESS)) return worker.fetch(new Request(address, { method: options?.method }), settings);
      const url = new URL(address);
      toTempest.push(url);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (busy-- > 0) return json({}, 429);
      if (url.searchParams.get('token') !== 'secret-1') return json({ status: { status_message: `bad ${address}` } }, 401);
      if (url.pathname.endsWith('/stations')) return json({ stations: [{ station_id: 7, name: 'Farm', latitude: 37.1, longitude: -92.2, station_meta: { elevation: 0 }, devices: [{ device_id: 2, device_type: 'ST', serial_number: 'ST-1' }] }] });
      if (url.pathname.endsWith('/better_forecast')) return json({ latitude: 37.1, longitude: -92.2, station: { name: 'x' }, forecast: { hourly: Array.from({ length: 240 }, (_, i) => ({ time: NOW + i * HOUR, air_temperature: 40, wind_avg: 5, precip_probability: 20, conditions: 'Clear' })) } });
      if (url.pathname.includes('/station/')) return json({ latitude: 37.1, longitude: -92.2, obs: [{ timestamp: NOW - 60, air_temperature: 5, wind_avg: 4, wind_direction: 315, sea_level_pressure: 1015 }] });
      const [from, to] = [Number(url.searchParams.get('time_start')), Number(url.searchParams.get('time_end'))];
      const obs = [];
      for (let t = Math.ceil(from / 600) * 600; t <= to; t += 600) obs.push([t, 0, 2, 4, 350, 3, 980, 10, 60, 0, 0, 100, 0, 0, 0, 0, 2.6, 1]);
      return json({ type: 'obs_st', obs });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives the reading without the token or the location', async () => {
    const raw = await (await worker.fetch(new Request(`${ADDRESS}/now`), env)).text();
    expect(raw).not.toMatch(/secret-1|37\.1|92\.2/);
    const now = await fetchFeedNow(ADDRESS);
    expect(now).toMatchObject({ stationId: 7, name: 'Farm', now: { tempF: 41, windMph: 8.9, windFromDeg: 315, rainTodayIn: null } });
    // The second phone's question didn't go to Tempest again.
    expect(toTempest.length).toBe(2);
  });

  it('gives four days of Tempest\'s forecast, without the location', async () => {
    const raw = await (await worker.fetch(new Request(`${ADDRESS}/forecast`), env)).text();
    expect(raw).not.toMatch(/secret-1|37\.1|92\.2/);
    const f = await fetchFeedForecast(ADDRESS);
    expect(f.hours).toHaveLength(96);
    expect(f.hours[0]).toEqual({ time: NOW * 1000, tempF: 40, windMph: 5, gustMph: null, windFromDeg: null, rainIn: null, rainChance: 20 });
    expect(toTempest.length).toBe(2);
    expect(toTempest[1].searchParams.get('units_temp')).toBe('f');
  });

  it('waits a moment when Tempest is busy', async () => {
    busy = 1;
    expect((await fetchFeedNow(ADDRESS)).name).toBe('Farm');
    expect(toTempest.length).toBe(3);
  });

  it('refuses anything but recent history', async () => {
    const status = async (path: string, method = 'GET') => (await worker.fetch(new Request(`${ADDRESS}${path}`, { method }), env)).status;
    expect(await status(`/history?start=${NOW - 6 * DAY}&end=${NOW}`)).toBe(400);
    expect(await status(`/history?start=${NOW - 60 * DAY}&end=${NOW - 59 * DAY}`)).toBe(400);
    expect(await status('/history')).toBe(400);
    expect(await status('/stations')).toBe(404);
    expect(await status('/now', 'POST')).toBe(405);
    expect(toTempest.length).toBe(0);
  });

  it('says what is wrong without giving the token away', async () => {
    settings = {};
    await expect(fetchFeedNow(ADDRESS)).rejects.toThrow('TEMPEST_TOKEN secret is not set');
    settings = { TEMPEST_TOKEN: 'old-token' };
    const text = await (await worker.fetch(new Request(`${ADDRESS}/now`), settings)).text();
    expect(text).toContain('did not accept');
    expect(text).not.toContain('old-token');
  });

  it('fills a day, then a month, then only what is new', async () => {
    let have: FeedHistory | null = null;
    const fill = async (days: number, now: number) => {
      const gaps = feedGaps(have, now - days * DAY, now);
      for (const gap of gaps) have = addToHistory(have, 7, gap, await fetchFeedHours(ADDRESS, gap.start, gap.end, 0), now - 31 * DAY);
      return gaps.length;
    };
    const whole = () => {
      const times = have!.hours.map((h) => h.time);
      return times.every((t, i) => !i || t - times[i - 1] === HOUR * 1000) ? times.length : -1;
    };
    expect(await fill(1, NOW)).toBe(2);
    expect(whole()).toBe(25);
    await fill(30, NOW);
    expect(whole()).toBe(30 * 24 + 1);
    expect(await fill(30, NOW)).toBe(1);
    // Three days away, then a look at just the last day: nothing lost, no gap.
    const later = NOW + 3 * DAY;
    vi.setSystemTime(later * 1000);
    expect(await fill(1, later)).toBe(1);
    expect(whole()).toBe(31 * 24 + 1);
  });
});

describe('The weather address', () => {
  it('takes only a workers.dev address, without anything after it', () => {
    expect(weatherAddress(' fenceline-weather.farm.workers.dev/now?x=1 ')).toBe(ADDRESS);
    for (const bad of ['', null, 'http://a.b.workers.dev', 'https://workers.dev.evil.com', 'https://example.com', 'my token']) expect(weatherAddress(bad)).toBeNull();
  });
});
