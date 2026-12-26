// Turns a Tempest's raw readings into the hub's units and hours. Used by the desktop
// side (tempest.cjs) and the phone page (src/field/useStationFeed.ts).
const HOUR = 3600;
const cToF = (c) => (c * 9) / 5 + 32;
const MPH = 2.236936;
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const MILE_KM = 1.609344;
const nearest = (km) => {
  const known = km.filter(isNumber);
  return known.length ? round(Math.min(...known) / MILE_KM, 1) : null;
};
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
      // The nearest strike; a minute with none has a distance of 0.
      strikeMi: nearest(list.filter((r) => r[15] > 0).map((r) => r[14])),
      batteryV: round(mean(column(16)), 2),
      rainMin: list.reduce((t, r) => t + (r[12] > 0 ? (isNumber(r[17]) ? r[17] : 1) : 0), 0),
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
    lastStrikeAt: obs.lightning_strike_last_epoch > 0 ? obs.lightning_strike_last_epoch * 1000 : null,
    lastStrikeMi: obs.lightning_strike_last_epoch > 0 && isNumber(obs.lightning_strike_last_distance) ? round(obs.lightning_strike_last_distance / MILE_KM, 1) : null,
    rainTodayMin: round(obs.precip_minutes_local_day, 0),
    // Tempest's corrected total (Rain Check) once there is one.
    rainYesterdayIn: inches(obs.precip_accum_local_yesterday_final ?? obs.precip_accum_local_yesterday),
    rainYesterdayMin: round(obs.precip_minutes_local_yesterday_final ?? obs.precip_minutes_local_yesterday, 0),
  };
}

// Ask for Tempest's own forecast in the hub's units.
export const FORECAST_UNITS = { units_temp: 'f', units_wind: 'mph', units_pressure: 'mb', units_precip: 'in', units_distance: 'mi' };

// Tempest's forecast for the station ("better_forecast"), hour by hour.
export function toForecastHours(hourly) {
  return (Array.isArray(hourly) ? hourly : [])
    .filter((h) => h && isNumber(h.time) && isNumber(h.air_temperature))
    .map((h) => ({
      time: h.time * 1000,
      tempF: round(h.air_temperature, 1),
      windMph: round(h.wind_avg, 1),
      gustMph: round(h.wind_gust, 1),
      windFromDeg: isNumber(h.wind_direction) ? h.wind_direction : null,
      rainIn: round(h.precip, 3),
      rainChance: round(h.precip_probability, 0),
    }))
    .sort((a, b) => a.time - b.time);
}
