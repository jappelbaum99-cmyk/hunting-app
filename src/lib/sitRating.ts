// Stand picks for a whole sit, not just one moment: each stand is rated every
// 15 minutes from the start of the sit to the end (wind, cone into bedding and
// thermals, the same as for a single moment), then the sit gets one rating:
// - Good: good for at least three quarters of the sit and never bad;
// - Bad: bad for at least a quarter of it (an hour of a four hour sit), since
//   scent blowing into bedding for that long can ruin the spot;
// - Maybe: anything in between.
import type { MapArea, MapMarker } from '@/types/models';
import type { Forecast } from '@/lib/weather';
import { weatherAt } from '@/lib/weather';
import { withThermals, type ElevationAt } from '@/lib/thermals';
import { rateStands, type RatedStand, type Sit, type StandRating } from '@/lib/standRating';

const STEP = 15 * 60_000;
const GOOD_SHARE = 0.75;
const BAD_SHARE = 0.25;

// A stretch of the sit with one rating, and why (from its first moment).
export interface SitStretch {
  start: number;
  end: number;
  rating: StandRating;
  reason: string;
}

export interface SitSummary {
  rating: StandRating;
  // Share of the sit that's good, maybe and bad, 0-1.
  good: number;
  bad: number;
  stretches: SitStretch[];
  // A short line, e.g. "Good until 8:30 AM, then bad: N wind is wrong for it."
  summary: string;
}

const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const WORDS: Record<StandRating, string> = { good: 'good', ok: 'maybe', bad: 'bad', unset: 'no winds set' };

// Each stand's rating through the sit, by stand id.
export function rateThroughSit(
  stands: MapMarker[],
  forecast: Forecast,
  sit: Sit,
  sensitiveAreas: MapArea[],
  elevationAt: ElevationAt,
  intersects: (path: [number, number][]) => string[],
): Record<string, SitSummary> {
  const times: number[] = [];
  for (let t = sit.start; t < sit.end; t += STEP) times.push(t);
  times.push(sit.end);
  const byStand = new Map<string, { time: number; r: RatedStand }[]>();
  for (const time of times) {
    const rated = withThermals(rateStands(stands, weatherAt(forecast, time), sensitiveAreas), forecast, time, elevationAt, intersects);
    for (const r of rated) {
      const list = byStand.get(r.stand.id) ?? [];
      list.push({ time, r });
      byStand.set(r.stand.id, list);
    }
  }
  const out: Record<string, SitSummary> = {};
  for (const [id, samples] of byStand) out[id] = summarize(samples, sit);
  return out;
}

function summarize(samples: { time: number; r: RatedStand }[], sit: Sit): SitSummary {
  // Stretches: runs of the same rating. Each sample stands for the time until the next one.
  const stretches: SitStretch[] = [];
  samples.forEach(({ time, r }, i) => {
    const end = i + 1 < samples.length ? samples[i + 1].time : sit.end;
    // The last check, at the very end, only closes the stretch before it.
    if (end <= time) return;
    const last = stretches[stretches.length - 1];
    if (last && last.rating === r.rating) last.end = end;
    else stretches.push({ start: time, end, rating: r.rating, reason: r.reason });
  });
  const total = Math.max(1, sit.end - sit.start);
  const share = (rating: StandRating) => stretches.filter((s) => s.rating === rating).reduce((t, s) => t + s.end - s.start, 0) / total;
  const good = share('good');
  const bad = share('bad');
  let rating: StandRating;
  if (stretches.every((s) => s.rating === 'unset')) rating = 'unset';
  else if (bad >= BAD_SHARE) rating = 'bad';
  else if (bad === 0 && good >= GOOD_SHARE) rating = 'good';
  else rating = 'ok';
  return { rating, good, bad, stretches, summary: summaryLine(stretches) };
}

function summaryLine(stretches: SitStretch[]): string {
  if (stretches.length === 0) return '';
  if (stretches.length === 1) {
    const only = stretches[0];
    return only.rating === 'unset' ? only.reason : `${cap(WORDS[only.rating])} the whole sit. ${only.reason}`;
  }
  // The changes through the sit, then why it's bad (or maybe) where it is.
  const parts = stretches.map((s, i) => (i === 0 ? `${cap(WORDS[s.rating])} until ${clock(s.end)}` : i === stretches.length - 1 ? `then ${WORDS[s.rating]}` : `${WORDS[s.rating]} until ${clock(s.end)}`));
  const worst = stretches.find((s) => s.rating === 'bad') ?? stretches.find((s) => s.rating === 'ok');
  return `${parts.join(', ')}.${worst ? ` ${cap(WORDS[worst.rating])} at ${clock(worst.start)}: ${worst.reason}` : ''}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
