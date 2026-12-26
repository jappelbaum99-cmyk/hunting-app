// Turns a Tempest's raw readings into the hub's units and hours. Used by the desktop
// side (tempest.cjs) and the phone page (src/field/useStationFeed.ts).
const HOUR = 3600;
const cToF = (c) => (c * 9) / 5 + 32;
const MPH = 2.236936;
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const round = (n, places) => (isNumber(n) ? Number(n.toFixed(places)) : null);

// Station pressure (mb) to what it would be at sea level, the way forecasts give it.
export function seaLevel(mb, meters) {
  return mb * Math.pow(1 + Math.pow(1013.25 / mb, 0.190284) * ((0.0065 * meters) / 288.15), 5.255114);
}

// Minute readings (a Tempest's "obs_st" rows) rolled up by clock hour. Wind
// direction is averaged as a push of the wind, so 350° and 10° make north.
export function toHours(rows, elevationM) {
  const groups = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || !isNumber(row[0])) continue;
    const start = Math.floor(row[0] / HOUR) * HOUR;
    if (!groups.has(start)) groups.set(start, []);
    groups.get(start).push(row);
  }
  const hours = [];
  for (const [start, list] of [...groups].sort((a, b) => a[0] - b[0])) {
    const column = (i) => list.map((r) => r[i]).filter(isNumber);
    const mean = (l) => (l.length ? l.reduce((t, n) => t + n, 0) / l.length : null);
    const temps = column(7).map(cToF);
    const gusts = column(3);
    const pressure = mean(column(6));
    let east = 0;
    let north = 0;
    for (const r of list) {
      if (!isNumber(r[2]) || !isNumber(r[4])) continue;
      east += r[2] * Math.sin((r[4] * Math.PI) / 180);
      north += r[2] * Math.cos((r[4] * Math.PI) / 180);
    }
    const wind = mean(column(2));
    hours.push({
      time: start * 1000,
      tempF: round(mean(temps), 1),
      lowF: temps.length ? round(Math.min(...temps), 1) : null,
      highF: temps.length ? round(Math.max(...temps), 1) : null,
      windMph: wind === null ? null : round(wind * MPH, 1),
      gustMph: gusts.length ? round(Math.max(...gusts) * MPH, 1) : null,
      // Calm air has no direction.
      windFromDeg: Math.hypot(east, north) < 1e-6 ? null : Math.round(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360) % 360,
      humidity: round(mean(column(8)), 0),
      pressureHpa: pressure === null ? null : round(seaLevel(pressure, elevationM), 1),
      rainIn: round(column(12).reduce((t, n) => t + n, 0) / 25.4, 3),
      sunWm2: round(mean(column(11)), 0),
      strikes: column(15).reduce((t, n) => t + n, 0),
    });
  }
  return hours;
}

// The newest reading, in the hub's units.
export function toNow(obs) {
  const f = (c) => (isNumber(c) ? round(cToF(c), 1) : null);
  const mph = (ms) => (isNumber(ms) ? round(ms * MPH, 1) : null);
  const inches = (mm) => (isNumber(mm) ? round(mm / 25.4, 2) : null);
  return {
    time: obs.timestamp * 1000,
    tempF: f(obs.air_temperature),
    feelsF: f(obs.feels_like),
    dewF: f(obs.dew_point),
    humidity: round(obs.relative_humidity, 0),
    windMph: mph(obs.wind_avg),
    gustMph: mph(obs.wind_gust),
    windFromDeg: isNumber(obs.wind_direction) ? obs.wind_direction : null,
    pressureHpa: round(obs.sea_level_pressure, 1),
    rainTodayIn: inches(obs.precip_accum_local_day),
    rainHourIn: inches(obs.precip_accum_last_1hr),
    uv: round(obs.uv, 1),
    sunWm2: round(obs.solar_radiation, 0),
    strikes3h: isNumber(obs.lightning_strike_count_last_3hr) ? obs.lightning_strike_count_last_3hr : 0,
  };
}
