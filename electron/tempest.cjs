// The family's own Tempest weather station, read through Tempest's free personal
// access (https://weatherflow.github.io/Tempest/api/). The owner makes a token on
// tempestwx.com and pastes it in the hub. The token is kept encrypted by Windows
// in the app's own folder: never in hub-data.json, backups, partner sync or logs,
// and the window never gets it back.
//
// Hourly readings are saved in Documents\Hunting Hub\weather, one file a year.
// Tempest keeps the minute-by-minute history, so hours the hub was closed for
// are filled in the next time it runs.
const fs = require('node:fs/promises');
const path = require('node:path');

const API = 'https://swd.weatherflow.com/swd/rest';
const HOUR = 3600;
const DAY = 24 * HOUR;
// Minute readings come at most five days to a request.
const CHUNK = 5 * DAY;
// How far back the first fetch goes.
const FIRST_DAYS = 90;
// Readings can reach Tempest late (its internet was out), so recent gaps are looked at again.
const RECHECK = 2 * DAY;

// Tempest's forecast changes slowly.
const FORECAST_MS = 30 * 60_000;
// How long what was forecast is kept, to hold against what happened.
const LOG_DAYS = 400;
const LOG_SENT_DAYS = 31;

const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
// Shared with the phone page, so it's a module the browser can load too.
const math = import('./tempestHours.mjs');

// Every Tempest in the account that's still sending readings.
function usableStations(list) {
  const found = [];
  for (const s of list ?? []) {
    const device = (s.devices ?? []).find((d) => d.device_type === 'ST' && d.serial_number);
    if (!device) continue;
    found.push({
      stationId: s.station_id,
      deviceId: device.device_id,
      name: s.name || s.public_name || 'Tempest',
      lat: isNumber(s.latitude) ? s.latitude : null,
      lng: isNumber(s.longitude) ? s.longitude : null,
      elevationM: (s.station_meta?.elevation ?? 0) + (device.device_meta?.agl ?? 0),
    });
  }
  return found;
}

function createTempest({ settingsFile, weatherDir, encrypt, decrypt, fetch, now = () => Date.now() }) {
  let syncing = null;
  let forecasted = null;
  let logging = Promise.resolve();

  async function readJson(file, fallback) {
    let text;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  }

  async function writeJson(file, value) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await fs.writeFile(temp, JSON.stringify(value), 'utf8');
    await fs.rename(temp, file);
  }

  const settings = () => readJson(settingsFile(), null);

  // Errors never carry the address, which has the token in it.
  async function get(token, route, params = {}) {
    let response;
    try {
      response = await fetch(`${API}${route}?${new URLSearchParams({ ...params, token })}`, { signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new Error("Couldn't reach Tempest. Check the internet connection.");
    }
    if (response.status === 401 || response.status === 403) throw new Error("Tempest didn't accept that token. Make a new one and paste it in.");
    if (response.status === 429) throw new Error('Tempest asked the hub to slow down. It will try again in a few minutes.');
    if (!response.ok) throw new Error(`Tempest answered ${response.status}. Try again in a few minutes.`);
    return response.json();
  }

  // What the window may know: never the token.
  const view = (s) => (s ? { stationId: s.stationId, name: s.name, lat: s.lat ?? null, lng: s.lng ?? null, stations: s.stations.map((x) => ({ stationId: x.stationId, name: x.name })) } : null);

  async function connect(rawToken) {
    const token = String(rawToken ?? '').trim();
    if (!token) throw new Error('Paste your Tempest token first.');
    const stations = usableStations((await get(token, '/stations')).stations);
    if (!stations.length) throw new Error('That account has no Tempest that is sending readings.');
    const saved = { token: encrypt(token), stations, ...stations[0] };
    await writeJson(settingsFile(), saved);
    return view(saved);
  }

  // Stations connected before the hub kept where they are get it filled in once.
  async function status() {
    const s = await settings();
    if (!s || s.lat !== undefined) return view(s);
    try {
      const stations = usableStations((await get(decrypt(s.token), '/stations')).stations);
      const station = stations.find((x) => x.stationId === s.stationId);
      if (!station) return view(s);
      const next = { ...s, stations, ...station };
      await writeJson(settingsFile(), next);
      return view(next);
    } catch {
      return view(s);
    }
  }

  async function pick(stationId) {
    const s = await settings();
    const station = s?.stations.find((x) => x.stationId === stationId);
    if (!station) throw new Error('That station is not in this account.');
    const next = { token: s.token, stations: s.stations, ...station };
    await writeJson(settingsFile(), next);
    return view(next);
  }

  // Forgets the token. Saved readings stay.
  const disconnect = () => fs.rm(settingsFile(), { force: true });

  async function latest() {
    const s = await settings();
    if (!s) return null;
    const data = await get(decrypt(s.token), `/observations/station/${s.stationId}`);
    const obs = data.obs?.[0];
    if (!obs || !isNumber(obs.timestamp)) throw new Error('The station has no readings right now.');
    return (await math).toNow(obs);
  }

  // Tempest's own forecast for the station.
  async function forecast() {
    const s = await settings();
    if (!s) return null;
    if (forecasted && forecasted.stationId === s.stationId && now() - forecasted.fetchedAt < FORECAST_MS) return forecasted;
    const { toForecastHours, FORECAST_UNITS } = await math;
    const data = await get(decrypt(s.token), '/better_forecast', { station_id: String(s.stationId), ...FORECAST_UNITS });
    const hours = toForecastHours(data.forecast?.hourly);
    if (!hours.length) throw new Error('Tempest sent no forecast.');
    forecasted = { stationId: s.stationId, fetchedAt: now(), hours };
    return forecasted;
  }

  // What Tempest and the public weather each said about a day ahead, kept so they
  // can be held against what the station then measured. An hour keeps the pair made
  // nearest to 24 hours before it. Gives back the last month's.
  async function runLog(rows) {
    const s = await settings();
    if (!s) return [];
    const file = path.join(weatherDir(), `tempest-${s.stationId}-forecasts.json`);
    const byTime = new Map(((await readJson(file, {})).hours ?? []).map((r) => [r.time, r]));
    const off = (r) => Math.abs(r.time - r.madeAt - DAY * 1000);
    const side = (x) => ({ tempF: isNumber(x?.tempF) ? x.tempF : null, windMph: isNumber(x?.windMph) ? x.windMph : null, rainIn: isNumber(x?.rainIn) ? x.rainIn : null });
    let changed = false;
    for (const r of Array.isArray(rows) ? rows.slice(0, 100) : []) {
      if (!isNumber(r?.time) || !isNumber(r.madeAt)) continue;
      const had = byTime.get(r.time);
      if (had && off(had) <= off(r)) continue;
      byTime.set(r.time, { time: r.time, madeAt: r.madeAt, tempest: side(r.tempest), model: side(r.model) });
      changed = true;
    }
    const hours = [...byTime.values()].filter((r) => r.time > now() - LOG_DAYS * DAY * 1000).sort((a, b) => a.time - b.time);
    if (changed) await writeJson(file, { station: s.name, stationId: s.stationId, hours });
    return hours.filter((r) => r.time > now() - LOG_SENT_DAYS * DAY * 1000);
  }

  // One at a time, so two saves can't lose each other's rows.
  function logForecast(rows) {
    const run = logging.then(() => runLog(rows));
    logging = run.catch(() => undefined);
    return run;
  }

  const yearFile = (s, year) => path.join(weatherDir(), `tempest-${s.stationId}-${year}.json`);
  const yearOf = (time) => new Date(time).getFullYear();

  async function readYear(s, year) {
    return (await readJson(yearFile(s, year), { hours: [] })).hours ?? [];
  }

  async function saveHours(s, hours) {
    const years = new Map();
    for (const h of hours) years.set(yearOf(h.time), [...(years.get(yearOf(h.time)) ?? []), h]);
    for (const [year, list] of years) {
      const byTime = new Map((await readYear(s, year)).map((h) => [h.time, h]));
      for (const h of list) byTime.set(h.time, h);
      await writeJson(yearFile(s, year), { station: s.name, stationId: s.stationId, hours: [...byTime.values()].sort((a, b) => a.time - b.time) });
    }
  }

  // Saved hours from one moment to another (epoch ms).
  async function history(from, to) {
    const s = await settings();
    if (!s) return [];
    const hours = [];
    for (let year = yearOf(from); year <= yearOf(to); year++) hours.push(...(await readYear(s, year)));
    return hours.filter((h) => h.time >= from && h.time <= to);
  }

  async function runSync() {
    const s = await settings();
    if (!s) return;
    const token = decrypt(s.token);
    const { toHours } = await math;
    const end = Math.floor(now() / 1000);
    let start = end - FIRST_DAYS * DAY;
    const progressFile = path.join(weatherDir(), `tempest-${s.stationId}-progress.json`);
    const { checkedTo } = await readJson(progressFile, {});
    if (isNumber(checkedTo)) {
      const newest = (await history((checkedTo - RECHECK) * 1000, now())).at(-1);
      start = newest ? newest.time / 1000 : checkedTo - RECHECK;
    }
    // Whole hours, so an hour is never saved from only part of its readings.
    start = Math.floor(start / HOUR) * HOUR;
    for (; start < end; start += CHUNK) {
      const stop = Math.min(start + CHUNK - 1, end);
      const data = await get(token, `/observations/device/${s.deviceId}`, { time_start: String(start), time_end: String(stop) });
      await saveHours(s, toHours(data.obs ?? [], s.elevationM));
      await writeJson(progressFile, { checkedTo: stop });
    }
  }

  // Brings the saved history up to now. One at a time.
  function sync() {
    syncing ??= runSync().finally(() => (syncing = null));
    return syncing;
  }

  return { status, connect, pick, disconnect, latest, forecast, logForecast, history, sync };
}

module.exports = { createTempest };
