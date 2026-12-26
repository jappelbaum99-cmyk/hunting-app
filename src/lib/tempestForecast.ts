// Tempest's own forecast for the family's station, and a record of what it and
// the public weather each said a day ahead, to see which comes closer here.
import type { StationHour } from '@/lib/station';
import type { Forecast } from '@/lib/weather';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface TempestHour {
  time: number;
  tempF: number | null;
  windMph: number | null;
  gustMph: number | null;
  windFromDeg: number | null;
  // Rain in the hour that starts at `time`.
  rainIn: number | null;
  rainChance: number | null;
}

export interface TempestForecast {
  stationId: number;
  fetchedAt: number;
  hours: TempestHour[];
}

export interface Said {
  tempF: number | null;
  windMph: number | null;
  rainIn: number | null;
}

export interface ForecastRow {
  time: number;
  madeAt: number;
  tempest: Said;
  model: Said;
}

// Both must have been fetched about now, or one had a head start.
const FRESH_MS = 90 * 60_000;
// "About a day ahead": wide enough that a hub opened once a day covers every hour.
const LEAD = [12 * HOUR, 36 * HOUR];

// What both say now about the hours around this time tomorrow.
export function forecastRows(tempest: TempestForecast | null, model: Forecast | null, now: number): ForecastRow[] {
  if (!tempest || !model || now - tempest.fetchedAt > FRESH_MS || now - model.fetchedAt > FRESH_MS) return [];
  const said = new Map(model.hours.map((h) => [h.time, h]));
  return tempest.hours.flatMap((h) => {
    const m = said.get(h.time);
    if (!m || h.time - now < LEAD[0] || h.time - now > LEAD[1]) return [];
    // The public weather gives an hour's rain at the end of it.
    const rainIn = said.get(h.time + HOUR)?.precipIn ?? null;
    return [{ time: h.time, madeAt: now, tempest: { tempF: h.tempF, windMph: h.windMph, rainIn: h.rainIn }, model: { tempF: m.tempF, windMph: m.windMph, rainIn } }];
  });
}

// How far off, on average, whichever way.
export interface Miss {
  tempest: number;
  model: number;
}

export interface ForecastScore {
  hours: number;
  temp: Miss | null;
  wind: Miss | null;
  rain: { station: number; tempest: number; model: number };
}

// Fewer hours than this say little.
const MIN_HOURS = 24;

// Both day-ahead forecasts against what the station measured. Null until there's enough.
export function scoreForecasts(rows: ForecastRow[], hours: StationHour[], now: number): ForecastScore | null {
  const byTime = new Map(hours.map((h) => [h.time, h]));
  const temps: Miss[] = [];
  const winds: Miss[] = [];
  const rain = { station: 0, tempest: 0, model: 0 };
  let count = 0;
  for (const r of rows) {
    const before = byTime.get(r.time - HOUR);
    const after = byTime.get(r.time);
    // The hour still going is only partly measured.
    if (!before || !after || r.time + HOUR > now || r.time < now - 30 * DAY) continue;
    count++;
    const miss = (list: Miss[], pick: (x: StationHour | Said) => number | null) => {
      const [a, b, t, m] = [pick(before), pick(after), pick(r.tempest), pick(r.model)];
      if (a === null || b === null || t === null || m === null) return;
      // Station hours are averages; the forecasts are for the moment between them.
      const real = (a + b) / 2;
      list.push({ tempest: Math.abs(t - real), model: Math.abs(m - real) });
    };
    miss(temps, (x) => x.tempF);
    miss(winds, (x) => x.windMph);
    if (r.tempest.rainIn !== null && r.model.rainIn !== null) {
      rain.station += after.rainIn;
      rain.tempest += r.tempest.rainIn;
      rain.model += r.model.rainIn;
    }
  }
  if (count < MIN_HOURS) return null;
  const mean = (l: Miss[]): Miss | null => (l.length ? { tempest: l.reduce((t, x) => t + x.tempest, 0) / l.length, model: l.reduce((t, x) => t + x.model, 0) / l.length } : null);
  return { hours: count, temp: mean(temps), wind: mean(winds), rain };
}
