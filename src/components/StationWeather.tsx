// The weather station's whole view, the same on the hub's Weather tab and the
// phone's: now, charts, the comparison and day by day. "Full page" opens it over
// everything, with larger charts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '@/components/Icon';
import { StationCompare, StationScore } from '@/components/StationCompare';
import { StationAlerts, StationHistory, StationNowCard, type ShownLines } from '@/components/StationViews';
import type { ModelWeather } from '@/data/useModelWeather';
import type { TempestOutlook } from '@/data/useTempestForecast';
import { useUsualWeather } from '@/data/useUsualWeather';
import type { StationHour, StationNow, StationPressure } from '@/lib/station';
import { useEscape } from '@/lib/useEscape';

const KEY = 'hunting-hub-weather-lines';

function loadShown(): ShownLines {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ShownLines> | null;
    return { model: saved?.model !== false, tempest: saved?.tempest !== false, usual: saved?.usual !== false };
  } catch {
    return { model: true, tempest: true, usual: true };
  }
}

export function StationWeather(props: {
  name: string;
  reading: StationNow;
  hours: StationHour[];
  trend?: StationPressure | null;
  now: number;
  days: number;
  onDays(days: number): void;
  loading: boolean;
  status?: ReactNode;
  note: ReactNode;
  // The public weather at the station. Null when it isn't known where the station is.
  model: ModelWeather | null;
  // Tempest's own forecast. Null when it can't be had.
  tempest: TempestOutlook | null;
  // This hub keeps a record of how each forecast did.
  scored?: boolean;
}) {
  const { name, reading, hours, now, days, model } = props;
  const forecast = model?.forecast ?? null;
  const usual = useUsualWeather(forecast);
  const [shown, setShown] = useState(loadShown);
  const [full, setFull] = useState(false);
  const change = (next: ShownLines) => {
    setShown(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Only a convenience.
    }
  };
  const view = (big: boolean) => (
    <>
      <StationAlerts reading={reading} hours={hours} now={now} />
      <StationNowCard reading={reading} hours={hours} now={now} trend={props.trend} forecast={shown.model ? forecast : null} usual={shown.usual ? usual : null} />
      <StationHistory
        hours={hours}
        now={now}
        days={days}
        onDays={props.onDays}
        loading={props.loading}
        status={props.status}
        note={props.note}
        big={big}
        forecast={forecast}
        usual={usual}
        tempest={props.tempest}
        shown={shown}
        onShown={model || props.tempest?.forecast ? change : undefined}
        compare={
          model && (
            <>
              <StationCompare name={name} reading={reading} hours={hours} model={model} usual={usual} now={now} days={days} tempest={!!props.tempest?.forecast} scored={props.scored} />
              {props.scored && props.tempest?.forecast && <StationScore forecast={forecast} log={props.tempest.log} hours={hours} now={now} />}
            </>
          )
        }
      />
    </>
  );
  return (
    <>
      <button className="station-full-open" onClick={() => setFull(true)}>
        <Icon name="expand" size={16} />
        Full page
      </button>
      {full ? null : view(false)}
      {full && (
        <FullPage name={name} onClose={() => setFull(false)}>
          {view(true)}
        </FullPage>
      )}
    </>
  );
}

function FullPage({ name, onClose, children }: { name: string; onClose(): void; children: ReactNode }) {
  useEscape(true, onClose);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => before?.focus?.();
  }, []);
  return createPortal(
    <div className="station-page" role="dialog" aria-modal="true" aria-label={`Weather at ${name}`}>
      <header className="station-page-head">
        <h2>Weather at {name}</h2>
        <button ref={close} onClick={onClose}>
          Close
        </button>
      </header>
      <div className="station-page-body station-view">{children}</div>
    </div>,
    document.body,
  );
}
