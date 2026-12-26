// The family's own weather station (a Tempest): what it reads now and the hourly
// readings the desktop app saves from it (electron/tempest.cjs).
import { compassPointOf } from '@/lib/standRating';
import { formatPressure, inHg, type PressureTrend } from '@/lib/weather';

export interface StationInfo {
  stationId: number;
  name: string;
  // Where it is, when Tempest says. Stays on this PC, except rounded in `near` below.
  lat?: number | null;
  lng?: number | null;
  // Every station in the account, for picking another.
  stations: { stationId: number; name: string }[];
}

export interface StationNow {
  time: number;
  tempF: number | null;
  feelsF: number | null;
  dewF: number | null;
  humidity: number | null;
  windMph: number | null;
  gustMph: number | null;
  windFromDeg: number | null;
  pressureHpa: number | null;
  rainTodayIn: number | null;
  rainHourIn: number | null;
  uv: number | null;
  sunWm2: number | null;
  strikes3h: number;
}

// One clock hour of readings. `time` is its start; pressure is at sea level.
export interface StationHour {
  time: number;
  tempF: number | null;
  lowF: number | null;
  highF: number | null;
  windMph: number | null;
  gustMph: number | null;
  windFromDeg: number | null;
  humidity: number | null;
  pressureHpa: number | null;
  rainIn: number;
  sunWm2: number | null;
  strikes: number;
}

const HOUR_MS = 3600_000;

// A reading older than this means the station (or its internet) is out.
export const STATION_STALE_MS = 30 * 60_000;

export interface StationPressure {
  inHg: number;
  // Null until there are readings from 3 hours before to compare with.
  trend: PressureTrend | null;
}

// How the pressure moved over the last 3 hours; a change under 0.7 hPa is steady,
// the same as the forecast's.
export function stationPressure(now: StationNow, hours: StationHour[]): StationPressure | null {
  if (now.pressureHpa === null) return null;
  const target = now.time - 3 * HOUR_MS;
  // The hour around that moment (each is stamped with its start).
  const before = hours.find((h) => h.pressureHpa !== null && h.time <= target && target < h.time + HOUR_MS);
  if (!before) return { inHg: inHg(now.pressureHpa), trend: null };
  const change = now.pressureHpa - before.pressureHpa!;
  return { inHg: inHg(now.pressureHpa), trend: change > 0.7 ? 'rising' : change < -0.7 ? 'falling' : 'steady' };
}

export const stationPressureText = (p: StationPressure) => (p.trend ? formatPressure({ inHg: p.inHg, trend: p.trend }) : `${p.inHg.toFixed(2)} inHg`);

// Which way the wind mostly came from, weighed by how hard it blew.
export function mainWind(hours: Pick<StationHour, 'windMph' | 'windFromDeg'>[]): number | null {
  let east = 0;
  let north = 0;
  for (const h of hours) {
    if (h.windMph === null || h.windFromDeg === null) continue;
    east += h.windMph * Math.sin((h.windFromDeg * Math.PI) / 180);
    north += h.windMph * Math.cos((h.windFromDeg * Math.PI) / 180);
  }
  if (Math.hypot(east, north) < 1e-6) return null;
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
}

export interface StationDay {
  // Local midnight.
  time: number;
  lowF: number | null;
  highF: number | null;
  rainIn: number;
  gustMph: number | null;
  windFromDeg: number | null;
}

const least = (l: (number | null)[]) => l.reduce<number | null>((m, n) => (n === null ? m : m === null ? n : Math.min(m, n)), null);
const most = (l: (number | null)[]) => l.reduce<number | null>((m, n) => (n === null ? m : m === null ? n : Math.max(m, n)), null);

// Hours rolled up by local day, newest first.
export function stationDays(hours: StationHour[]): StationDay[] {
  const days = new Map<number, StationHour[]>();
  for (const h of hours) {
    const day = new Date(h.time).setHours(0, 0, 0, 0);
    days.set(day, [...(days.get(day) ?? []), h]);
  }
  return [...days]
    .sort((a, b) => b[0] - a[0])
    .map(([time, list]) => ({
      time,
      lowF: least(list.map((h) => h.lowF)),
      highF: most(list.map((h) => h.highF)),
      rainIn: list.reduce((t, h) => t + h.rainIn, 0),
      gustMph: most(list.map((h) => h.gustMph)),
      windFromDeg: mainWind(list),
    }));
}

// "5 min ago".
export function agoText(time: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.round(hours / 24)} days ago`;
}

// The sidebar card's line.
export function stationTeaser(info: StationInfo | null | undefined, reading: StationNow | null, now: number): string {
  if (!info) return 'Connect your Tempest station';
  if (!reading) return info.name;
  if (now - reading.time > STATION_STALE_MS) return `Last reading ${agoText(reading.time, now)}`;
  const temp = reading.tempF === null ? null : `${Math.round(reading.tempF)}°`;
  const wind = reading.windMph === null ? null : reading.windMph < 0.5 ? 'Calm' : `${reading.windFromDeg === null ? '' : `${compassPointOf(reading.windFromDeg)} `}${Math.round(reading.windMph)} mph`;
  return [temp, wind].filter(Boolean).join(' · ') || info.name;
}

// The station's map pin and what its popout says, or null when it isn't known where it is.
export function stationPin(info: StationInfo | null | undefined, reading: StationNow | null, now: number): { at: [number, number]; name: string; temp: string; rain: string; age: string } | null {
  if (!info || typeof info.lat !== 'number' || typeof info.lng !== 'number') return null;
  const rain = reading?.rainTodayIn ?? null;
  const lastHour = reading?.rainHourIn ?? 0;
  return {
    at: [info.lng, info.lat],
    name: info.name,
    temp: typeof reading?.tempF === 'number' ? `${Math.round(reading.tempF)}°F` : 'No reading',
    rain: rain === null ? 'Rain today unknown' : `Rain today ${rain.toFixed(2)} in${lastHour >= 0.005 ? `, ${lastHour.toFixed(2)} in the last hour` : ''}`,
    age: reading ? `Measured ${agoText(reading.time, now)}` : 'Waiting for the station',
  };
}

// The station for the camp's phones, kept on the camp document: the newest
// reading and the last day's hours. Never the token, or just where the station is.
export interface CampWeather {
  stationId: number;
  name: string;
  // The station to about half a mile, so phones can look up Open-Meteo there too.
  near?: { lat: number; lng: number } | null;
  now: StationNow;
  pressure: StationPressure | null;
  hours: Pick<StationHour, 'time' | 'tempF' | 'windMph' | 'gustMph' | 'windFromDeg' | 'rainIn'>[];
}

// Every write sends the camp document to each open phone, so not too often.
export const CAMP_WEATHER_MS = 15 * 60_000;
// Another station in the same camp takes over only once the first has gone quiet.
const CAMP_WEATHER_TAKEOVER_MS = 60 * 60_000;

// What to send the camp, or null when it already has a recent enough reading
// (often from a partner's hub reading the same station).
export function campWeatherToSend(info: StationInfo | null | undefined, reading: StationNow | null, hours: StationHour[], camp: CampWeather | null, now: number): CampWeather | null {
  if (!info || !reading || now - reading.time > STATION_STALE_MS) return null;
  if (camp && reading.time - camp.now.time < (camp.stationId === info.stationId ? CAMP_WEATHER_MS : CAMP_WEATHER_TAKEOVER_MS)) return null;
  return {
    stationId: info.stationId,
    name: info.name,
    near: typeof info.lat === 'number' && typeof info.lng === 'number' ? { lat: Math.round(info.lat * 100) / 100, lng: Math.round(info.lng * 100) / 100 } : null,
    now: reading,
    pressure: stationPressure(reading, hours),
    hours: hours
      .filter((h) => h.time > reading.time - 24 * HOUR_MS)
      .map(({ time, tempF, windMph, gustMph, windFromDeg, rainIn }) => ({ time, tempF, windMph, gustMph, windFromDeg, rainIn })),
  };
}

export function unpackCampWeather(text: string | null | undefined): CampWeather | null {
  if (!text) return null;
  try {
    const w = JSON.parse(text) as Partial<CampWeather>;
    return typeof w.now?.time === 'number' && Array.isArray(w.hours) ? (w as CampWeather) : null;
  } catch {
    return null;
  }
}
