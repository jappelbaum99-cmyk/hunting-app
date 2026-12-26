// The weather station's views, the same on the hub's Weather tab and the phone page's.
import { useState, type PointerEvent, type ReactNode } from 'react';

import { agoText, stationDays, stationPressure, stationPressureText, type StationHour, type StationNow, type StationPressure } from '@/lib/station';
import { compassPointOf } from '@/lib/standRating';
import { inHg } from '@/lib/weather';

const RANGES = [
  { days: 1, label: '24 hours' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

const whole = (n: number | null, unit = '') => (n === null ? '–' : `${Math.round(n)}${unit}`);

// What the station reads now.
export function StationNowCard({ reading, hours, now, trend }: { reading: StationNow; hours: StationHour[]; now: number; trend?: StationPressure | null }) {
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
export function StationHistory(props: { hours: StationHour[]; now: number; days: number; onDays(days: number): void; loading: boolean; status?: ReactNode; note: ReactNode; compare?: ReactNode }) {
  const { days, now } = props;
  const end = Math.floor(now / 3600_000) * 3600_000;
  const start = end - (days * 24 - 1) * 3600_000;
  const shown = props.hours.filter((h) => h.time >= start && h.time <= end);
  const daily = stationDays(props.hours);
  return (
    <>
      <div className="station-ranges" role="group" aria-label="Time shown">
        {RANGES.map((r) => (
          <button key={r.days} className={r.days === days ? 'active' : ''} aria-pressed={r.days === days} onClick={() => props.onDays(r.days)}>
            {r.label}
          </button>
        ))}
      </div>
      {props.status}
      {shown.length > 0 ? (
        <>
          <HourChart title="Temperature" hours={shown} start={start} end={end} value={(h) => h.tempF} format={(n) => `${Math.round(n)}°`} minSpan={10} />
          <HourChart title="Wind" note="line: average, dots: gusts" hours={shown} start={start} end={end} value={(h) => h.windMph} dots={(h) => h.gustMph} zero format={(n) => `${Math.round(n)} mph`} minSpan={10} detail={(h) => `${h.windFromDeg === null ? '' : `${compassPointOf(h.windFromDeg)} `}${whole(h.windMph)} mph, gusts ${whole(h.gustMph)}`} />
          <HourChart title="Pressure" hours={shown} start={start} end={end} value={(h) => (h.pressureHpa === null ? null : inHg(h.pressureHpa))} format={(n) => `${n.toFixed(2)} inHg`} minSpan={0.2} />
          <HourChart title="Rain" hours={shown} start={start} end={end} value={(h) => h.rainIn} bars zero format={(n) => `${n.toFixed(2)} in`} minSpan={0.1} total={`${shown.reduce((t, h) => t + h.rainIn, 0).toFixed(2)} in total`} />
        </>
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
  // A second, dashed line to compare with, and what the two are called.
  other?(h: T): number | null;
  // A third, faint line behind them: what's usual.
  usual?(h: T): number | null;
  names?: string[];
  bars?: boolean;
  zero?: boolean;
  // Keeps a quiet day from looking wild.
  minSpan: number;
  format(n: number): string;
  detail?(h: T): string;
}) {
  const { hours, start, end, value, dots, other, usual, format } = props;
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
  const width = Math.max(1, (W / slots) * 0.75);
  return (
    <figure className="station-chart">
      <figcaption>
        <strong>{props.title}</strong>
        <span className="muted" aria-live="polite">
          {picked ? `${when(picked.time)}: ${props.detail ? props.detail(picked) : pickedValue === null ? 'no reading' : format(pickedValue!)}` : (props.total ?? props.note ?? '')}
        </span>
      </figcaption>
      {props.names && (
        <div className="station-legend muted" aria-hidden>
          {props.names.map((name, i) => (
            <span key={name} className={`station-key${['', ' other', ' usual'][i]}`}>
              {name}
            </span>
          ))}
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
          <line x1={0} x2={W} y1={y(low)} y2={y(low)} className="station-axis" />
          <line x1={0} x2={W} y1={y(high)} y2={y(high)} className="station-axis" />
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
        <span className="station-high">{format(high)}</span>
        <span className="station-low">{format(low)}</span>
      </div>
      <div className="station-times">
        <span>{edge(start)}</span>
        <span>{edge(end)}</span>
      </div>
    </figure>
  );
}
