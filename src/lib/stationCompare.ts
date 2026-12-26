// The family's station beside Open-Meteo's estimate for the same place: how far
// apart they are, and the forecast corrected by what the station usually shows.
import { mainWind, type StationHour } from '@/lib/station';
import { metersBetween } from '@/lib/trails';
import { usualAt, type UsualWeather } from '@/lib/usualWeather';
import { type Forecast, type ForecastHour } from '@/lib/weather';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// Past this the station isn't telling you about the place.
const NEAR_M = 5 * 1609;
// Corrections come from the last two weeks, once there are enough days to trust.
const BIAS_DAYS = 14;
const MIN_BIAS_DAYS = 5;
// Below this the wind wanders, so its direction isn't compared.
const STEADY_MPH = 3;

export function nearStation(at: { lat?: number | null; lng?: number | null } | null | undefined, lng: number, lat: number): boolean {
  return !!at && typeof at.lat === 'number' && typeof at.lng === 'number' && metersBetween([at.lng, at.lat], [lng, lat]) <= NEAR_M;
}

// What the station measured, in the form Open-Meteo gives: temperature and wind
// at the moment, gusts and rain over the hour before.
interface Measured {
  tempF: number | null;
  windMph: number | null;
  gustMph: number | null;
  windFromDeg: number | null;
  rainIn: number;
}

const middle = (a: number | null, b: number | null) => (a === null || b === null ? null : (a + b) / 2);

function measuredAt(byTime: Map<number, StationHour>, time: number, now: number): Measured | null {
  const before = byTime.get(time - HOUR);
  const after = byTime.get(time);
  // The hour still going is only partly measured.
  if (!before || !after || time + HOUR > now) return null;
  return { tempF: middle(before.tempF, after.tempF), windMph: middle(before.windMph, after.windMph), gustMph: before.gustMph, windFromDeg: mainWind([before, after]), rainIn: before.rainIn };
}

export interface ComparePair {
  time: number;
  station: Measured;
  model: ForecastHour;
}

export function comparePairs(hours: StationHour[], model: Forecast, from: number, now: number): ComparePair[] {
  const byTime = new Map(hours.map((h) => [h.time, h]));
  return model.hours.flatMap((m) => {
    if (m.time < from || m.time > now) return [];
    const station = measuredAt(byTime, m.time, now);
    return station ? [{ time: m.time, station, model: m }] : [];
  });
}

// The station's hour beside the public weather's and the usual, for the charts.
// Station hours are averages, so the public temperature, wind and pressure are
// averaged across the hour too, and its rain is the hour's own.
export interface LineHour {
  time: number;
  station: StationHour | null;
  model: { tempF: number; windMph: number; pressureHpa: number; rainIn: number } | null;
  usual: { tempF: number; windMph: number } | null;
}

export function hourlyLines(hours: StationHour[], forecast: Forecast | null, usual: UsualWeather | null, start: number, end: number): LineHour[] {
  const measured = new Map(hours.map((h) => [h.time, h]));
  const estimated = new Map(forecast?.hours.map((h) => [h.time, h]) ?? []);
  const out: LineHour[] = [];
  for (let time = start; time <= end; time += HOUR) {
    const a = estimated.get(time);
    const b = estimated.get(time + HOUR);
    out.push({
      time,
      station: measured.get(time) ?? null,
      model: a && b ? { tempF: (a.tempF + b.tempF) / 2, windMph: (a.windMph + b.windMph) / 2, pressureHpa: (a.pressureHpa + b.pressureHpa) / 2, rainIn: b.precipIn } : null,
      usual: usualAt(usual, time),
    });
  }
  return out;
}

export interface Side {
  station: number;
  model: number;
}

export interface CompareSummary {
  hours: number;
  temp: Side | null;
  // Averages of each day's coldest and warmest hour.
  low: Side | null;
  high: Side | null;
  wind: Side | null;
  gust: Side | null;
  rain: Side;
  // The hour the temperatures were furthest apart.
  biggest: { time: number; diff: number } | null;
  // Share of the hours with a steady wind when both had it from about the same way (within 45°).
  sameWind: number | null;
}

const mean = (l: number[]) => l.reduce((t, n) => t + n, 0) / l.length;
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

export function summarize(pairs: ComparePair[]): CompareSummary | null {
  if (!pairs.length) return null;
  const both = (pick: (x: Measured | ForecastHour) => number | null, list = pairs) => list.flatMap((p) => { const s = pick(p.station); const m = pick(p.model); return s === null || m === null ? [] : [{ time: p.time, station: s, model: m }]; });
  const side = (list: Side[], roll: (l: number[]) => number): Side | null => (list.length ? { station: roll(list.map((x) => x.station)), model: roll(list.map((x) => x.model)) } : null);
  const temps = both((x) => x.tempF);
  const byDay = new Map<number, typeof temps>();
  for (const t of temps) {
    const day = new Date(t.time).setHours(0, 0, 0, 0);
    byDay.set(day, [...(byDay.get(day) ?? []), t]);
  }
  // Part of a day would miss its low or high; a single day's worth counts as one.
  const whole = [...byDay.values()].filter((d) => d.length >= 20);
  const days = whole.length ? whole : temps.length >= 20 ? [temps] : [];
  const ends = (roll: (...l: number[]) => number) => side(days.map((d) => side(d, (l) => roll(...l))!), mean);
  const steady = both((x) => x.windFromDeg, pairs.filter((p) => (p.station.windMph ?? 0) >= STEADY_MPH));
  const biggest = temps.reduce<{ time: number; diff: number } | null>((best, t) => (!best || Math.abs(t.station - t.model) > Math.abs(best.diff) ? { time: t.time, diff: t.station - t.model } : best), null);
  return {
    hours: pairs.length,
    temp: side(temps, mean),
    low: ends(Math.min),
    high: ends(Math.max),
    wind: side(both((x) => x.windMph), mean),
    gust: side(both((x) => x.gustMph), (l) => Math.max(...l)),
    rain: { station: pairs.reduce((t, p) => t + p.station.rainIn, 0), model: pairs.reduce((t, p) => t + p.model.precipIn, 0) },
    biggest,
    sameWind: steady.length >= 6 ? steady.filter((s) => turn(s.station, s.model) <= 45).length / steady.length : null,
  };
}

// The forecast as it should turn out at the station: measured temperature and
// rain for the hours gone by, and coming temperatures moved by how far off
// Open-Meteo has lately been at that time of day. Wind is left alone: a station
// near the ground or a building reads lighter than a stand. Null without enough
// days to go by.
export function localForecast(forecast: Forecast, hours: StationHour[], model: Forecast, now: number): Forecast | null {
  const pairs = comparePairs(hours, model, now - BIAS_DAYS * DAY, now).filter((p) => p.station.tempF !== null);
  const byClock = Array.from({ length: 24 }, () => [] as number[]);
  for (const p of pairs) byClock[new Date(p.time).getHours()].push(p.station.tempF! - p.model.tempF);
  if (byClock.some((l) => l.length < MIN_BIAS_DAYS)) return null;
  const byTime = new Map(hours.map((h) => [h.time, h]));
  return {
    ...forecast,
    hours: forecast.hours.map((h) => {
      const measured = h.time <= now ? measuredAt(byTime, h.time, now) : null;
      const usual = h.tempF + mean(byClock[new Date(h.time).getHours()]);
      return { ...h, tempF: measured?.tempF ?? usual, precipIn: measured?.rainIn ?? h.precipIn };
    }),
  };
}

// What the station measured through a hunt.
export interface HuntMeasured {
  tempF: number | null;
  pressureHpa: number | null;
  // Three hours before, for the trend.
  pressureBeforeHpa: number | null;
  lowF: number | null;
  highF: number | null;
  windMph: number | null;
  gustMph: number | null;
  windFromDeg: number | null;
  rainIn: number;
}

export function measuredDuring(hours: StationHour[], start: number, end: number): HuntMeasured | null {
  const hourOf = (time: number) => hours.find((h) => h.time <= time && time < h.time + HOUR);
  const first = hourOf(start);
  if (!first) return null;
  const list = hours.filter((h) => h.time + HOUR > start && h.time <= end);
  const numbers = (pick: (h: StationHour) => number | null) => list.map(pick).filter((n): n is number => n !== null);
  const [lows, highs, winds, gusts] = [numbers((h) => h.lowF), numbers((h) => h.highF), numbers((h) => h.windMph), numbers((h) => h.gustMph)];
  return {
    tempF: first.tempF,
    pressureHpa: first.pressureHpa,
    pressureBeforeHpa: hourOf(start - 3 * HOUR)?.pressureHpa ?? null,
    lowF: lows.length ? Math.min(...lows) : null,
    highF: highs.length ? Math.max(...highs) : null,
    windMph: winds.length ? mean(winds) : null,
    gustMph: gusts.length ? Math.max(...gusts) : null,
    windFromDeg: mainWind(list),
    rainIn: list.reduce((t, h) => t + h.rainIn, 0),
  };
}
