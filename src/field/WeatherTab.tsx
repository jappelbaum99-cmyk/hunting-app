import { type ReactNode } from 'react';

import { StationCompare } from '@/components/StationCompare';
import { StationHistory, StationNowCard } from '@/components/StationViews';
import { useModelWeather } from '@/data/useModelWeather';
import type { StationFeed } from '@/field/useStationFeed';
import { stationFresh } from '@/field/StationCard';
import { agoText } from '@/lib/station';

// Everything the camp's own weather station has: now, charts and day by day.
// The internet forecast follows it.
export function WeatherTab(props: { feed: StationFeed | null; hasAddress: boolean; inCamp: boolean; loading: boolean; error: string | null; online: boolean; days: number; onDays(days: number): void; onRefresh(): void; forecast: ReactNode }) {
  const { feed } = props;
  const now = Date.now();
  const model = useModelWeather(feed?.near, props.online);
  return (
    <>
      <section className="field-card station-view">
        <h2>{feed?.name ?? 'Weather'}</h2>
        {!feed && !props.loading && (
          <p className="field-hint">
            {!props.inCamp ? 'Join your camp (Camp tab) to see its weather station.' : props.hasAddress ? (props.online ? 'No reading from the weather station yet.' : 'The weather station needs signal the first time.') : 'No weather station yet. One shows here once a hub connects it.'}
          </p>
        )}
        {!feed && props.loading && <p className="field-hint">Getting the weather…</p>}
        {props.error && props.online && <p className="field-warn">{props.error}{feed ? ' Showing the last reading.' : ''}</p>}
        {feed && !stationFresh(feed.reading.time, now) && <p className="field-warn">Measured {agoText(feed.reading.time, now)}, so it may have changed.</p>}
        {feed && (
          <>
            <StationNowCard reading={feed.reading} hours={feed.hours} now={now} trend={feed.trend} />
            <StationHistory
              hours={feed.hours}
              now={now}
              days={props.days}
              onDays={props.onDays}
              loading={props.loading}
              compare={feed.near && <StationCompare name={feed.name} reading={feed.reading} hours={feed.hours} model={model} now={now} days={props.days} />}
              status={
                props.loading && feed.direct ? (
                  <p className="field-hint">Getting the station&apos;s history…</p>
                ) : !feed.direct && props.days > 1 ? (
                  <p className="field-hint">Phones get only the last 24 hours from the hub. Older days need the always-on weather address (hub, Weather).</p>
                ) : !props.online ? (
                  <p className="field-hint">No signal. Showing what this phone has saved.</p>
                ) : null
              }
              note={<p className="muted weather-age">Gusts in mph, rain in inches.{feed.direct ? ' Pick 7 or 30 days for more days here.' : ''}</p>}
            />
            <p className="muted weather-age">
              Data from{' '}
              <a href="https://tempest.earth" target="_blank" rel="noreferrer">
                WeatherFlow Tempest
              </a>
              {feed.direct && (
                <>
                  {' · '}
                  <button className="station-refresh" onClick={props.onRefresh} disabled={props.loading || !props.online}>
                    Refresh
                  </button>
                </>
              )}
            </p>
          </>
        )}
      </section>
      {props.forecast}
    </>
  );
}
