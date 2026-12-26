// What's usual for a day at a place: the same dates over the last ten years, from
// Open-Meteo's free history.
import { fetchHistory, type Forecast } from '@/lib/weather';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const YEARS = 10;
const MIN_YEARS = 5;
// Days covered before the day it was fetched, and after, so it lasts a week.
const BACK = 31;
const AHEAD = 7;
// Each day is averaged with these on both sides, so one odd storm doesn't make a spike.
const AROUND = 3;

export interface UsualWeather {
  // Local midnight of the first day in `days`.
  from: number;
  fetchedAt: number;
  // The first and last year averaged.
  years: [number, number];
  // The point the history is for.
  grid: { lat: number; lng: number } | null;
  // By hour of the day, then the day's low, high and rain.
  days: { temp: number[]; wind: number[]; lowF: number; highF: number; rainIn: number }[];
}

const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
const addDays = (day: number, n: number) => {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};
const yearsBefore = (day: number, n: number) => {
  const d = new Date(day);
  return new Date(d.getFullYear() - n, d.getMonth(), d.getDate()).getTime();
};
// Rounded, because a day can be 23 or 25 hours long.
const daysBetween = (from: number, to: number) => Math.round((midnight(to) - from) / DAY);
const mean = (l: number[]) => l.reduce((t, n) => t + n, 0) / l.length;
const localDate = (time: number) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Averages past years' hours, each year's set beside the first day it stands for.
export function averageYears(seasons: { first: number; hours: Forecast['hours'] }[], length: number): UsualWeather['days'] | null {
  const byDay = Array.from({ length: length + 2 * AROUND }, () => [] as { temp: number[]; wind: number[]; rain: number }[]);
  for (const s of seasons) {
    const mine = new Map<number, { temp: number[]; wind: number[]; rain: number }>();
    for (const h of s.hours) {
      const day = daysBetween(s.first, h.time) + AROUND;
      if (day < 0 || day >= byDay.length || h.tempF === null) continue;
      const d = mine.get(day) ?? { temp: [], wind: [], rain: 0 };
      const hour = new Date(h.time).getHours();
      d.temp[hour] = h.tempF;
      d.wind[hour] = h.windMph;
      d.rain += h.precipIn;
      mine.set(day, d);
    }
    // A day cut off by the end of the data would give a wrong low, high or rain.
    for (const [day, d] of mine) if (Object.keys(d.temp).length >= 23) byDay[day].push(d);
  }
  const days = Array.from({ length }, (_, i) => {
    const near = byDay.slice(i, i + 2 * AROUND + 1).flat();
    const hourly = (pick: 'temp' | 'wind') => Array.from({ length: 24 }, (_x, h) => mean(near.map((d) => d[pick][h]).filter((n) => n !== undefined)));
    const temps = near.map((d) => d.temp.filter((n) => n !== undefined));
    return { temp: hourly('temp'), wind: hourly('wind'), lowF: mean(temps.map((t) => Math.min(...t))), highF: mean(temps.map((t) => Math.max(...t))), rainIn: mean(near.map((d) => d.rain)) };
  });
  return days.every((d) => Number.isFinite(d.lowF) && d.temp.every(Number.isFinite)) ? days : null;
}

export async function fetchUsual(lat: number, lng: number, now: number, signal?: AbortSignal): Promise<UsualWeather> {
  const from = addDays(midnight(now), -BACK);
  const length = BACK + AHEAD + 1;
  const got = await Promise.allSettled(
    Array.from({ length: YEARS }, async (_, i) => {
      const first = yearsBefore(from, i + 1);
      // A day more at each end, because the history comes in UTC days.
      const history = await fetchHistory(lat, lng, localDate(addDays(first, -AROUND - 1)), localDate(addDays(first, length + AROUND)), signal, ['temperature_2m', 'wind_speed_10m', 'wind_direction_10m', 'precipitation']);
      return { first, history };
    }),
  );
  const seasons = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
  const days = seasons.length >= MIN_YEARS ? averageYears(seasons.map((s) => ({ first: s.first, hours: s.history.hours })), length) : null;
  if (!days) throw new Error('The weather history is busy');
  const years = seasons.map((s) => new Date(addDays(s.first, BACK)).getFullYear());
  return { from, fetchedAt: now, years: [Math.min(...years), Math.max(...years)], grid: seasons[0].history.grid ?? null, days };
}

// Still covers everything up to now.
export const usualCovers = (usual: UsualWeather, now: number) => daysBetween(usual.from, now) < usual.days.length && daysBetween(usual.from, now) >= BACK;

export function usualAt(usual: UsualWeather | null, time: number): { tempF: number; windMph: number } | null {
  const day = usual?.days[daysBetween(usual.from, time)];
  const hour = new Date(time).getHours();
  return day ? { tempF: day.temp[hour], windMph: day.wind[hour] } : null;
}

// The same roll-up the comparison shows, for the hours compared.
export function usualOver(usual: UsualWeather | null, times: number[]): { tempF: number; lowF: number; highF: number; windMph: number; rainIn: number } | null {
  if (!usual || !times.length) return null;
  const at = times.map((t) => usualAt(usual, t));
  const count = new Map<number, number>();
  for (const t of times) count.set(daysBetween(usual.from, t), (count.get(daysBetween(usual.from, t)) ?? 0) + 1);
  const parts = [...count].map(([day, hours]) => ({ day: usual.days[day], hours }));
  if (at.some((a) => !a) || parts.some((p) => !p.day)) return null;
  // Part of a day counts for that much of its low, high and rain.
  const share = (pick: (d: UsualWeather['days'][number]) => number) => parts.reduce((t, p) => t + pick(p.day) * p.hours, 0) / times.length;
  return { tempF: mean(at.map((a) => a!.tempF)), windMph: mean(at.map((a) => a!.windMph)), lowF: share((d) => d.lowF), highF: share((d) => d.highF), rainIn: parts.reduce((t, p) => t + (p.day.rainIn * p.hours) / 24, 0) };
}
