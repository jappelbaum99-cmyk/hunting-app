// The weather station's views, the same on the hub's Weather tab and the phone page's.
import { useState, type PointerEvent, type ReactNode } from 'react';

import { agoText, stationDays, stationPressure, stationPressureText, type StationHour, type StationNow, type StationPressure } from '@/lib/station';
import { compassPointOf } from '@/lib/standRating';
import { hourlyLines, type LineHour } from '@/lib/stationCompare';
import { usualAt, usualOver, type UsualWeather } from '@/lib/usualWeather';
import { inHg, weatherAt, type Forecast } from '@/lib/weather';

// Lines drawn with the station's own: the public weather, and the usual for the day.
export interface ShownLines {
  model: boolean;
  usual: boolean;
}

const RANGES = [
  { days: 1, label: '24 hours' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

const whole = (n: number | null, unit = '') => (n === null ? '–' : `${Math.round(n)}${unit}`);

// What the station reads now.
export function StationNowCard({ reading, hours, now, trend, forecast, usual }: { reading: StationNow; hours: StationHour[]; now: number; trend?: StationPressure | null; forecast?: Forecast | null; usual?: UsualWeather | null }) {
  const model = forecast ? weatherAt(forecast, reading.time) : null;
  const normal = usualAt(usual ?? null, reading.time);
  const pressure = trend ?? stationPressure(reading, hours);
  return (
      <div className="station-card-now">
        <div className="station-now">
          <strong className="station-temp">{whole(reading.tempF, '°')}</strong>
          <span className="muted">
            Feels like {whole(reading.feelsF, '°')}
            <br />
            {agoText(reading.time, now)}
          </span>
          <span className="station-now-wind">
            {reading.windFromDeg !== null && !!reading.windMph && (
              <svg viewBox="0 0 24 24" width={28} height={28} className="wind-mini" aria-hidden>
                <g transform={`rotate(${reading.windFromDeg + 180} 12 12)`}>
                  <path d="M12 3 18 15h-4.5V21h-3V15H6Z" fill="currentColor" />
                </g>
              </svg>
            )}
            <span>
              <span className="station-wind">{!reading.windMph ? (reading.windMph === null ? '–' : 'Calm') : `${reading.windFromDeg === null ? '' : `${compassPointOf(reading.windFromDeg)} `}${Math.round(reading.windMph)} mph`}</span>
              <br />
              <span className="muted">Gusts {whole(reading.gustMph)}</span>
            </span>
          </span>
        </div>
        {(model || normal) && (
          <div className="station-now-others">
            {model && (
              <span className="station-key other">
                Public weather {Math.round(model.tempF)}°, {compassPointOf(model.windFromDeg)} {Math.round(model.windMph)} mph
              </span>
            )}
            {normal && (
              <span className="station-key usual">
                Usually {Math.round(normal.tempF)}°, {Math.round(normal.windMph)} mph
              </span>
            )}
          </div>
        )}
        <dl className="station-facts">
          <Fact label="Pressure" value={pressure ? stationPressureText(pressure) : '–'} />
          <Fact label="Rain today" value={reading.rainTodayIn === null ? '–' : `${reading.rainTodayIn.toFixed(2)} in`} />
          <Fact label="Humidity" value={whole(reading.humidity, '%')} />
          <Fact label="Dew point" value={whole(reading.dewF, '°')} />
          <Fact label="UV index" value={whole(reading.uv)} />
          <Fact label="Lightning, 3 hr" value={reading.strikes3h ? `${reading.strikes3h} strike${reading.strikes3h === 1 ? '' : 's'}` : 'None'} />
        </dl>
      </div>
  );
}

// Charts for the time picked, and a line for each day. `status` shows under the picker.
export function StationHistory(props: { hours: StationHour[]; now: number; days: number; onDays(days: number): void; loading: boolean; status?: ReactNode; note: ReactNode; compare?: ReactNode; big?: boolean; forecast: Forecast | null; usual: UsualWeather | null; shown: ShownLines; onShown?(shown: ShownLines): void }) {
  const { days, now } = props;
  const end = Math.floor(now / 3600_000) * 3600_000;
  const start = end - (days * 24 - 1) * 3600_000;
  const shown = props.hours.filter((h) => h.time >= start && h.time <= end);
  const daily = stationDays(props.hours);
  const { big, onShown } = props;
  const forecast = props.shown.model ? props.forecast : null;
  const usual = props.shown.usual ? props.usual : null;
  const lines = hourlyLines(shown, forecast, usual, start, end);
  const model = (pick: (m: NonNullable<LineHour['model']>) => number | null) => (forecast ? (h: LineHour) => (h.model ? pick(h.model) : null) : undefined);
  const normal = usualOver(usual, lines.map((h) => h.time));
  const inches = (n: number) => `${n.toFixed(2)} in`;
  const rain = [
    `${inches(shown.reduce((t, h) => t + h.rainIn, 0))} in total`,
    forecast && `public ${lines.reduce((t, h) => t + (h.model?.rainIn ?? 0), 0).toFixed(2)}`,
    normal && `usually ${normal.rainIn.toFixed(2)}`,
  ].filter(Boolean);
  return (
    <>
      <div className={`station-controls${big ? ' big' : ''}`}>
      <div className="station-ranges" role="group" aria-label="Time shown">
        {RANGES.map((r) => (
          <button key={r.days} className={r.days === days ? 'active' : ''} aria-pressed={r.days === days} onClick={() => props.onDays(r.days)}>
            {r.label}
          </button>
        ))}
      </div>
      {onShown && (
        <div className="station-toggles" role="group" aria-label="Lines shown with the station's">
          <button className={`station-key other${props.shown.model ? ' on' : ''}`} aria-pressed={props.shown.model} onClick={() => onShown({ ...props.shown, model: !props.shown.model })}>
            Public weather
          </button>
          <button className={`station-key usual${props.shown.usual ? ' on' : ''}`} aria-pressed={props.shown.usual} onClick={() => onShown({ ...props.shown, usual: !props.shown.usual })}>
            Usual for the day
          </button>
        </div>
      )}
      </div>
      {props.status}
      {shown.length > 0 ? (
        <div className={`station-charts${big ? ' big' : ''}`}>
          <HourChart title="Temperature" big={big} hours={lines} start={start} end={end} value={(h) => h.station?.tempF ?? null} other={model((m) => m.tempF)} usual={usual ? (h) => h.usual?.tempF ?? null : undefined} format={(n) => `${Math.round(n)}°`} minSpan={10} />
          <HourChart title="Wind" note="line: average, dots: gusts" big={big} hours={lines} start={start} end={end} value={(h) => h.station?.windMph ?? null} dots={(h) => h.station?.gustMph ?? null} other={model((m) => m.windMph)} usual={usual ? (h) => h.usual?.windMph ?? null : undefined} zero format={(n) => `${Math.round(n)} mph`} minSpan={10} detail={(h) => (h.station ? `${h.station.windFromDeg === null ? '' : `${compassPointOf(h.station.windFromDeg)} `}${whole(h.station.windMph)} mph, gusts ${whole(h.station.gustMph)}` : 'no reading')} />
          <HourChart title="Pressure" big={big} hours={lines} start={start} end={end} value={(h) => (typeof h.station?.pressureHpa === 'number' ? inHg(h.station.pressureHpa) : null)} other={model((m) => inHg(m.pressureHpa))} format={(n) => `${n.toFixed(2)} inHg`} minSpan={0.2} />
          <HourChart title="Rain" big={big} hours={lines} start={start} end={end} value={(h) => h.station?.rainIn ?? null} other={model((m) => m.rainIn)} bars zero format={inches} minSpan={0.1} total={rain.join(', ')} />
        </div>
      ) : (
        !props.loading && <p className="empty">No saved readings for this time yet.</p>
      )}

      {props.compare}

      {daily.length > 0 && (
        <section className="station-days-block">
          <h2>Day by day</h2>
          <table className="station-days">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Low</th>
                <th scope="col">High</th>
                <th scope="col">Wind</th>
                <th scope="col">Gust</th>
                <th scope="col">Rain</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.time}>
                  <th scope="row">{new Date(d.time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</th>
                  <td>{whole(d.lowF, '°')}</td>
                  <td>{whole(d.highF, '°')}</td>
                  <td>{d.windFromDeg === null ? '–' : compassPointOf(d.windFromDeg)}</td>
                  <td>{whole(d.gustMph)}</td>
                  <td>{d.rainIn >= 0.005 ? d.rainIn.toFixed(2) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {props.note}
        </section>
      )}

    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const W = 400;
const H = 96;

// One measure over time. Point at it (or use the arrow keys) to read an hour.
export function HourChart<T extends { time: number }>(props: {
  title: string;
  note?: string;
  total?: string;
  hours: T[];
  start: number;
  end: number;
  value(h: T): number | null;
  dots?(h: T): number | null;
  // A second, dashed line: the public weather.
  other?(h: T): number | null;
  // A third, faint line behind them: what's usual.
  usual?(h: T): number | null;
  bars?: boolean;
  // The full page's larger chart, with more marks along both sides.
  big?: boolean;
  zero?: boolean;
  // Keeps a quiet day from looking wild.
  minSpan: number;
  format(n: number): string;
  detail?(h: T): string;
}) {
  const { hours, start, end, value, dots, other, usual, format, big } = props;
  const [at, setAt] = useState<number | null>(null);
  const all = hours.flatMap((h) => [value(h), dots?.(h) ?? null, other?.(h) ?? null, usual?.(h) ?? null]).filter((n): n is number => n !== null);
  if (!all.length) return null;
  let low = props.zero ? 0 : Math.min(...all);
  let high = Math.max(...all);
  const short = props.minSpan - (high - low);
  if (short > 0) {
    high += props.zero ? short : short / 2;
    low -= props.zero ? 0 : short / 2;
  }
  const slots = (end - start) / 3600_000 + 1;
  const x = (time: number) => (((time - start) / 3600_000 + 0.5) / slots) * W;
  const y = (n: number) => H - 4 - ((n - low) / (high - low)) * (H - 8);
  // A gap in the readings breaks the line.
  const line = (pick: (h: T) => number | null) => {
    let path = '';
    let last: number | null = null;
    for (const h of hours) {
      const n = pick(h);
      if (n === null) continue;
      path += `${last === h.time - 3600_000 ? 'L' : 'M'}${x(h.time).toFixed(1)} ${y(n).toFixed(1)}`;
      last = h.time;
    }
    return path;
  };
  const picked = hours.find((h) => h.time === at) ?? null;
  const pickedValue = picked && value(picked);
  const when = (time: number) => new Date(time).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
  const edge = (time: number) => new Date(time).toLocaleString(undefined, slots <= 24 ? { weekday: 'short', hour: 'numeric' } : { month: 'short', day: 'numeric' });
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const time = start + ((e.clientX - box.left) / box.width) * slots * 3600_000 - 1800_000;
    setAt(hours.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a)).time);
  };
  const step = (by: number) => {
    const i = hours.findIndex((h) => h.time === at);
    setAt(hours[i < 0 ? hours.length - 1 : Math.min(hours.length - 1, Math.max(0, i + by))].time);
  };
  const also = (h: T) =>
    [
      ['public', other?.(h)],
      ['usually', usual?.(h)],
    ]
      .map(([label, n]) => (typeof n === 'number' ? `, ${label} ${format(n)}` : ''))
      .join('');
  const levels = big ? [0, 0.25, 0.5, 0.75, 1].map((f) => low + f * (high - low)) : [low, high];
  // Midnights (every few days over a month), or every four hours of one day.
  const marks: number[] = [];
  if (big)
    for (let t = start; t <= end; t += 3600_000) {
      const hour = new Date(t).getHours();
      if (slots <= 24 ? hour % 4 === 0 : hour === 0) marks.push(t);
    }
  const every = Math.ceil(marks.length / 8);
  const ticks = marks.filter((_, i) => i % every === 0);
  const tickText = (t: number) => {
    const d = new Date(t);
    if (slots <= 24) return d.toLocaleString(undefined, { hour: 'numeric' });
    return slots <= 200 ? `${d.toLocaleString(undefined, { weekday: 'short' })} ${d.getDate()}` : d.toLocaleString(undefined, { month: 'short', day: 'numeric' });
  };
  // A tick marks the start of its hour.
  const left = (t: number) => (t - start) / 3600_000 / slots;
  const width = Math.max(1, (W / slots) * 0.75);
  return (
    <figure className={`station-chart${big ? ' big' : ''}`}>
      <figcaption>
        <strong>{props.title}</strong>
        <span className="muted" aria-live="polite">
          {picked ? `${when(picked.time)}: ${props.detail ? props.detail(picked) : pickedValue === null ? 'no reading' : format(pickedValue!)}${also(picked)}` : (props.total ?? props.note ?? '')}
        </span>
      </figcaption>
      {(other || usual) && (
        <div className="station-legend muted" aria-hidden>
          <span className="station-key">Station</span>
          {other && <span className="station-key other">Public weather</span>}
          {usual && <span className="station-key usual">Usual for the day</span>}
        </div>
      )}
      <div className="station-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          tabIndex={0}
          aria-label={`${props.title}, ${format(Math.min(...all))} to ${format(Math.max(...all))}`}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            step(e.key === 'ArrowLeft' ? -1 : 1);
          }}
        >
          {levels.map((n) => (
            <line key={n} x1={0} x2={W} y1={y(n)} y2={y(n)} className="station-axis" />
          ))}
          {ticks.map((t) => (
            <line key={t} x1={left(t) * W} x2={left(t) * W} y1={0} y2={H} className="station-axis" />
          ))}
          {usual && <path d={line(usual)} className="station-usual" />}
          {props.bars
            ? hours.map((h) => {
                const n = value(h);
                return n ? <rect key={h.time} x={x(h.time) - width / 2} width={width} y={y(n)} height={y(0) - y(n)} className="station-bar" /> : null;
              })
            : <path d={line(value)} className="station-line" />}
          {other && <path d={line(other)} className="station-other" />}
          {/* A dot is a zero-length round-capped line, so it stays round when the chart stretches. */}
          {dots && <path d={hours.map((h) => { const n = dots(h); return n === null ? '' : `M${x(h.time).toFixed(1)} ${y(n).toFixed(1)}h0`; }).join('')} className="station-dots" />}
          {picked && <line x1={x(picked.time)} x2={x(picked.time)} y1={0} y2={H} className="station-cross" />}
          {picked && !props.bars && pickedValue !== null && <path d={`M${x(picked.time)} ${y(pickedValue!)}h0`} className="station-point" />}
        </svg>
        {levels.map((n) => (
          <span key={n} className="station-level" style={{ top: `${(y(n) / H) * 100}%` }}>
            {format(n)}
          </span>
        ))}
      </div>
      {big ? (
        <div className="station-ticks" aria-hidden>
          {ticks.map((t) => left(t) < 0.94 && (
            <span key={t} style={{ left: `${left(t) * 100}%` }}>
              {tickText(t)}
            </span>
          ))}
        </div>
      ) : (
        <div className="station-times">
          <span>{edge(start)}</span>
          <span>{edge(end)}</span>
        </div>
      )}
    </figure>
  );
}
