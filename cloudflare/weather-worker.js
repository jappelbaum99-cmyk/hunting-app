// Fenceline weather: a small program for Cloudflare Workers (free plan) that lets
// the camp's phones read the family's Tempest station at any hour, with no PC on.
// Paste this whole file into a Worker, then add a Secret named TEMPEST_TOKEN
// under Settings > Variables and Secrets. See README, "Weather on phones around
// the clock". With more than one station, add a variable STATION_ID to pick one.
//
// It only ever answers three questions, and never gives out the token or where the
// station is:
//   /now                        the newest reading
//   /history?start=...&end=...  readings between two times (epoch seconds, 5 days at most)
//   /forecast                   Tempest's own forecast for the station, the next 4 days

const API = 'https://swd.weatherflow.com/swd/rest';
const DAY = 86400;
const MAX_DAYS_BACK = 40;
// What a phone may see of the newest reading.
const FIELDS = [
  'timestamp', 'air_temperature', 'feels_like', 'dew_point', 'relative_humidity', 'wind_avg', 'wind_gust', 'wind_direction',
  'sea_level_pressure', 'precip_accum_local_day', 'precip_accum_last_1hr', 'uv', 'solar_radiation', 'lightning_strike_count_last_3hr',
  'lightning_strike_last_epoch', 'lightning_strike_last_distance', 'precip_minutes_local_day', 'precip_accum_local_yesterday', 'precip_accum_local_yesterday_final',
  'precip_minutes_local_yesterday', 'precip_minutes_local_yesterday_final',
];
const FORECAST_FIELDS = ['time', 'air_temperature', 'wind_avg', 'wind_gust', 'wind_direction', 'precip', 'precip_probability'];
const FORECAST_UNITS = { units_temp: 'f', units_wind: 'mph', units_pressure: 'mb', units_precip: 'in', units_distance: 'mi' };
const FORECAST_HOURS = 96;

// Kept while Cloudflare keeps this copy running, so many phones make few requests.
let station = null;
let newest = null;
let coming = null;

class Problem extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function reply(body, status, seconds) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'cache-control': seconds ? `public, max-age=${seconds}` : 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

// Tempest's own error text is never passed on: the address it's about has the token in it.
async function ask(env, route, params = {}) {
  const token = (env.TEMPEST_TOKEN || '').trim();
  if (!token) throw new Problem('The TEMPEST_TOKEN secret is not set.', 500);
  let response;
  // Tempest now and then answers "too many requests" for a moment; a short wait clears it.
  for (const wait of [0, 1000, 2500]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      response = await fetch(`${API}${route}?${new URLSearchParams({ ...params, token })}`);
    } catch {
      throw new Problem('Tempest could not be reached.', 502);
    }
    if (response.status !== 429) break;
  }
  if (response.status === 401 || response.status === 403) throw new Problem('Tempest did not accept the token.', 502);
  if (!response.ok) throw new Problem(`Tempest answered ${response.status}.`, 502);
  return response;
}

async function findStation(env) {
  const now = Date.now();
  if (station && now - station.at < 6 * 3600_000) return station;
  const list = (await (await ask(env, '/stations')).json()).stations || [];
  for (const s of list) {
    if (env.STATION_ID && String(s.station_id) !== String(env.STATION_ID).trim()) continue;
    const device = (s.devices || []).find((d) => d.device_type === 'ST' && d.serial_number);
    if (!device) continue;
    const meters = ((s.station_meta && s.station_meta.elevation) || 0) + ((device.device_meta && device.device_meta.agl) || 0);
    station = { at: now, id: s.station_id, device: device.device_id, name: s.name || s.public_name || 'Tempest', elevationM: Math.round(meters) };
    return station;
  }
  throw new Problem('No Tempest that is sending readings was found.', 502);
}

async function getNow(env) {
  if (newest && Date.now() - newest.at < 45_000) return newest.body;
  const s = await findStation(env);
  const data = await (await ask(env, `/observations/station/${s.id}`)).json();
  const obs = data.obs && data.obs[0];
  if (!obs) throw new Problem('The station has no readings right now.', 502);
  const body = JSON.stringify({ stationId: s.id, name: s.name, elevationM: s.elevationM, obs: Object.fromEntries(FIELDS.map((f) => [f, obs[f] ?? null])) });
  newest = { at: Date.now(), body };
  return body;
}

async function getForecast(env) {
  if (coming && Date.now() - coming.at < 30 * 60_000) return coming.body;
  const s = await findStation(env);
  const data = await (await ask(env, '/better_forecast', { station_id: String(s.id), ...FORECAST_UNITS })).json();
  const hourly = (data.forecast && data.forecast.hourly) || [];
  if (!hourly.length) throw new Problem('Tempest sent no forecast.', 502);
  const body = JSON.stringify({ stationId: s.id, hourly: hourly.slice(0, FORECAST_HOURS).map((h) => Object.fromEntries(FORECAST_FIELDS.map((f) => [f, h[f] ?? null]))) });
  coming = { at: Date.now(), body };
  return body;
}

export default {
  async fetch(request, env) {
    try {
      if (request.method !== 'GET') throw new Problem('Not allowed.', 405);
      const url = new URL(request.url);
      if (url.pathname === '/' || url.pathname === '/now') return reply(await getNow(env), 200, 30);
      if (url.pathname === '/forecast') return reply(await getForecast(env), 200, 900);
      if (url.pathname === '/history') {
        const start = Number(url.searchParams.get('start'));
        const end = Number(url.searchParams.get('end'));
        const now = Math.floor(Date.now() / 1000);
        if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start || end - start > 5 * DAY || start < now - MAX_DAYS_BACK * DAY || start > now) throw new Problem('Ask for 5 days or less, from the last 40.', 400);
        const s = await findStation(env);
        const data = await ask(env, `/observations/device/${s.device}`, { time_start: String(start), time_end: String(end) });
        // Passed straight through: the free plan allows little work per request, and the phone does the sums.
        return reply(data.body, 200, end < now - DAY ? 3600 : 60);
      }
      throw new Problem('Nothing here.', 404);
    } catch (error) {
      return reply(JSON.stringify({ error: error instanceof Problem ? error.message : 'Something went wrong.' }), error instanceof Problem ? error.status : 500, 0);
    }
  },
};
