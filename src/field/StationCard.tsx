import { StationAlerts } from '@/components/StationViews';
import type { StationFeed } from '@/field/useStationFeed';
import { agoText, stationPressure, stationPressureText } from '@/lib/station';
import { compassPointOf } from '@/lib/standRating';

// Older than this, the wind may well have changed: the forecast goes first.
const FRESH_MS = 60 * 60_000;
// Older than this it's no use to anyone.
const GONE_MS = 2 * 86_400_000;

export const stationFresh = (time: number | undefined, now: number) => time !== undefined && now - time < FRESH_MS;

const whole = (n: number | null, unit = '') => (n === null ? '–' : `${Math.round(n)}${unit}`);

// The camp's own weather station in short, on the Hunt tab.
export function StationCard({ feed, now, onMore }: { feed: StationFeed; now: number; onMore(): void }) {
  const r = feed.reading;
  if (now - r.time > GONE_MS) return null;
  const pressure = feed.trend ?? stationPressure(r, feed.hours);
  return (
    <section className="field-card weather-now station-card">
      <h2>{feed.name}</h2>
      <StationAlerts reading={r} hours={feed.hours} now={now} />
      <div className="weather-now-main">
        <strong>{whole(r.tempF, '°')}</strong>
        <span>
          Wind {r.windMph === null ? '–' : r.windMph < 0.5 ? 'calm' : `${r.windFromDeg === null ? '' : `${compassPointOf(r.windFromDeg)} `}${Math.round(r.windMph)} mph`}
          {r.gustMph !== null && r.gustMph >= 1 ? `, gusts ${Math.round(r.gustMph)}` : ''}
        </span>
      </div>
      <p className="station-more">
        Feels like {whole(r.feelsF, '°')}
        {r.rainTodayIn !== null && ` · Rain today ${r.rainTodayIn.toFixed(2)} in`}
        {pressure && ` · ${stationPressureText(pressure)}`}
      </p>
      {stationFresh(r.time, now) ? <p className="muted weather-age">Measured {agoText(r.time, now)}</p> : <p className="field-warn">Measured {agoText(r.time, now)}, so it may have changed.</p>}
      <button onClick={onMore}>Charts and past days</button>
      <p className="muted weather-age">Data from WeatherFlow Tempest</p>
    </section>
  );
}
