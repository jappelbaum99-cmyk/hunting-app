// The station read through the family's small Cloudflare program
// (cloudflare/weather-worker.js), which holds the token. Phones use it at any
// hour, whether or not a hub is running.
import { toForecastHours, toHours, toNow } from '../../electron/tempestHours.mjs';

import type { StationHour, StationNow } from '@/lib/station';
import type { TempestForecast } from '@/lib/tempestForecast';

const HOUR = 3600;
const CHUNK = 5 * 24 * HOUR;

// The program's address, tidied; null when it isn't one of Cloudflare's free
// addresses (the only kind the hub is allowed to open, too).
export function weatherAddress(text: string | null | undefined): string | null {
  const typed = (text ?? '').trim();
  if (!typed) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
    return url.protocol === 'https:' && url.hostname.endsWith('.workers.dev') && !url.username && !url.port ? url.origin : null;
  } catch {
    return null;
  }
}

async function get(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Couldn't reach the weather address.");
  }
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !body) throw new Error(typeof body?.error === 'string' ? body.error : `The weather address answered ${response.status}.`);
  return body;
}

export interface FeedNow {
  stationId: number;
  name: string;
  elevationM: number;
  now: StationNow;
}

export async function fetchFeedNow(address: string, signal?: AbortSignal): Promise<FeedNow> {
  const body = await get(`${address}/now`, signal);
  const obs = body.obs as Record<string, number | null> | undefined;
  if (typeof body.stationId !== 'number' || typeof obs?.timestamp !== 'number') throw new Error("That address isn't the weather program.");
  return { stationId: body.stationId, name: String(body.name || 'Tempest'), elevationM: Number(body.elevationM) || 0, now: toNow(obs) };
}

export async function fetchFeedHours(address: string, start: number, end: number, elevationM: number, signal?: AbortSignal): Promise<StationHour[]> {
  const body = await get(`${address}/history?start=${start}&end=${end}`, signal);
  return toHours(Array.isArray(body.obs) ? body.obs : [], elevationM);
}

// Tempest's own forecast. A weather address set up before it had this answers with an error.
export async function fetchFeedForecast(address: string, signal?: AbortSignal): Promise<TempestForecast> {
  const body = await get(`${address}/forecast`, signal);
  const hours = toForecastHours(body.hourly);
  if (typeof body.stationId !== 'number' || !hours.length) throw new Error('No forecast from the weather address.');
  return { stationId: body.stationId, fetchedAt: Date.now(), hours };
}

// Hours a phone has, and the stretch of time it has asked about (epoch seconds,
// both on the hour; the hour at `to` was still going).
export interface FeedHistory {
  stationId: number;
  from: number;
  to: number;
  hours: StationHour[];
}

// What's still to fetch to have everything since `from`: the newest part first,
// then further back, five days at a time.
export function feedGaps(have: Pick<FeedHistory, 'from' | 'to'> | null, from: number, now: number): { start: number; end: number }[] {
  const wanted = Math.floor(from / HOUR) * HOUR;
  const thisHour = Math.floor(now / HOUR) * HOUR;
  const gaps: { start: number; end: number }[] = [];
  // Away a few days: catch up rather than start over and lose the older days.
  const known = have && have.to >= Math.min(wanted, thisHour - CHUNK) && have.to <= thisHour ? have : { from: thisHour, to: thisHour };
  for (let start = known.to; start <= now; start += CHUNK) gaps.push({ start, end: Math.max(start + 1, Math.min(start + CHUNK - 1, now)) });
  for (let end = known.from; end > wanted; end -= CHUNK) gaps.push({ start: Math.max(wanted, end - CHUNK), end: end - 1 });
  return gaps;
}

// Adds a fetched part, and lets go of hours from before `keepFrom`.
export function addToHistory(have: FeedHistory | null, stationId: number, gap: { start: number; end: number }, hours: StationHour[], keepFrom: number): FeedHistory {
  const joins = have && have.stationId === stationId && gap.start <= have.to + HOUR && gap.end >= have.from - 1 ? have : null;
  const byTime = new Map((joins?.hours ?? []).map((h) => [h.time, h]));
  for (const h of hours) byTime.set(h.time, h);
  const endHour = Math.floor(gap.end / HOUR) * HOUR;
  const keep = Math.floor(keepFrom / HOUR) * HOUR;
  return {
    stationId,
    from: Math.max(keep, Math.min(joins?.from ?? gap.start, gap.start)),
    to: Math.max(joins?.to ?? endHour, endHour),
    hours: [...byTime.values()].filter((h) => h.time >= keep * 1000).sort((a, b) => a.time - b.time),
  };
}
