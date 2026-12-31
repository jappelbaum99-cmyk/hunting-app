import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { THERMAL_RATING_LABELS, thermalSummary, type ThermalState } from '@/lib/thermals';
import { Icon } from '@/components/Icon';
import { useEscape } from '@/lib/useEscape';

import { AreaChart } from '@/components/AreaChart';
import { DEFAULT_RUT_PEAK, drivers, rutPhase, type Opportunity, type WindowScore } from '@/lib/deerActivity';
import { compassPointOf, RATING_LABELS, todayIndex, type RatedStand, type Sit, type StandRating } from '@/lib/standRating';
import { hourAt, hoursBetween, weatherAt, type Forecast, type ForecastHour, formatPressure, inHg, pressureAt } from '@/lib/weather';
import type { Property } from '@/types/models';
import type { BestSit } from '@/app/standPicks';
import type { SitSummary } from '@/lib/sitRating';
import { StationAlerts } from '@/components/StationViews';
import type { TempContest } from '@/lib/stationCompare';
import { agoText, stationPressureText, type StationHour, type StationNow, type StationPressure } from '@/lib/station';

export type ForecastState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; forecast: Forecast };

interface ForecastPanelProps {
  // The family's weather station, when it's close by and reading.
  measured: { name: string; reading: StationNow; hours: StationHour[]; pressure: StationPressure | null } | null;
  state: ForecastState;
  // Set when the temperatures are Tempest's, because they've come closer here.
  tempest: TempContest | null;
  // Where the forecast is for, in words.
  place: string;
  properties: Property[];
  // null = all stands.
  propertyId: string | null;
  sits: Sit[];
  // The picked sit, or null when a single hour was picked from the strip.
  sitId: string | null;
  // Where the time slider is (or the picked hour).
  selectedTime: number;
  ratedStands: RatedStand[];
  // Rating groups whose cones are shown on the map.
  coneGroups: StandRating[];
  onToggleCones(group: StandRating): void;
  // Every group's cones on at once, or all off.
  onSetConeGroups(groups: StandRating[]): void;
  // Thermals at the picked time, and whether their scent paths show on the map.
  thermal: ThermalState | null;
  showThermals: boolean;
  onToggleThermals(): void;
  onPropertyChange(id: string | null): void;
  onSitChange(sit: Sit): void;
  // Slider moved within the current sit. Must be a stable function.
  onTimeChange(time: number): void;
  // A single hour picked from the strip, leaving the sit.
  onHourPick(time: number): void;
  // The picked sit's start and end changed by hand, and put back.
  sitTimesChanged: boolean;
  onSitTimes(start: number, end: number): void;
  onSitTimesReset(): void;
  onPickStand(id: string): void;
  onRefresh(): void;
  onClose(): void;
  // Opens "Test a stand spot".
  onTestStand(): void;
  // Deer activity for each morning and evening sit, by sit id.
  activity: Record<string, WindowScore>;
  // Hunting Opportunity for each stand in the picked sit, by stand id.
  opportunities: Record<string, Opportunity>;
  // The top few sits coming up, shown first.
  bestSits: BestSit[];
  // Camera evidence for the activity card.
  evidence: { daylightBucks: number; newest: number | null; taggedOnly: boolean } | null;
  rutPeak: string | undefined;
  onRutPeakChange(peak: string): void;
}

const HOURS_SHOWN = 36;
const HOUR = 3600_000;
// Play glides through the whole sit in this long, whatever its length.
const PLAY_DURATION_MS = 14_000;
// How often play moves the time: about 30 a second keeps the cones and paths
// fluid without redrawing the map more than it can keep up with.
const PLAY_FRAME_MS = 33;
const GROUPS: StandRating[] = ['good', 'ok', 'bad', 'unset'];
// The wind's own say on a stand row, beside the thermals'.
const WIND_WORDS: Record<StandRating, string> = { good: 'good', ok: 'fair', bad: 'bad', unset: '' };

// Chart hues, checked for contrast and color-blind separation on the dark panels.
const TEMP_COLOR = '#d96f17';
const WIND_COLOR = '#1f97c9';
const RAIN_COLOR = '#9a7af5';
const PRESSURE_COLOR = '#199e70';

function formatHour(time: number): string {
  return new Date(time).toLocaleTimeString(undefined, { hour: 'numeric' });
}

function formatClock(time: number): string {
  return new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// Small arrow pointing where the wind blows to.
function WindArrow({ fromDeg, size = 16 }: { fromDeg: number; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="wind-mini" aria-hidden>
      <g transform={`rotate(${fromDeg + 180} 12 12)`}>
        <path d="M12 3 18 15h-4.5V21h-3V15H6Z" fill="currentColor" />
      </g>
    </svg>
  );
}

export function ForecastPanel(props: ForecastPanelProps) {
  const { state, properties, propertyId } = props;

  return (
    <div className="forecast">
      <div className="forecast-header">
        <button className="back" onClick={props.onClose}>
          ‹ Back
        </button>
        <h2>Hunt Forecast</h2>
      </div>

      {properties.length > 1 && (
        <select
          className="forecast-property"
          value={propertyId ?? ''}
          onChange={(e) => props.onPropertyChange(e.target.value || null)}
          aria-label="Property"
        >
          <option value="">All stands</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}

      {state.status === 'loading' && <p className="empty">Getting the forecast…</p>}
      {state.status === 'error' && (
        <div className="forecast-error">
          <p className="empty">Couldn't get the forecast: {state.message}. The weather needs an internet connection.</p>
          <button onClick={props.onRefresh}>Try again</button>
        </div>
      )}
      {state.status === 'ready' && <ReadyForecast {...props} forecast={state.forecast} />}
    </div>
  );
}

function ReadyForecast(props: ForecastPanelProps & { forecast: Forecast }) {
  const { forecast, sits, sitId, selectedTime, ratedStands } = props;
  const sit = sits.find((s) => s.id === sitId) ?? null;
  const now = Date.now();
  const strip = forecast.hours.filter((h) => h.time >= now - HOUR).slice(0, HOURS_SHOWN);
  const updatedMinutes = Math.round((now - forecast.fetchedAt) / 60_000);
  const stripHour = sit ? null : hourAt(forecast, selectedTime).time;

  return (
    <>
      <BestSits bestSits={props.bestSits} sitId={sitId} hasStands={ratedStands.length > 0} onSitChange={props.onSitChange} />

      <DayCards forecast={forecast} sits={sits} sitId={sitId} activity={props.activity} onSitChange={props.onSitChange} />

      {sit && props.activity[sit.id] && (
        <ActivityCard score={props.activity[sit.id]} sit={sit} evidence={props.evidence} rutPeak={props.rutPeak} onRutPeakChange={props.onRutPeakChange} />
      )}

      {props.measured && (sit ? sit.start - HOUR <= now && now <= sit.end : Math.abs(selectedTime - now) < HOUR) && <MeasuredNow {...props.measured} forecast={forecast} now={now} />}
      {props.tempest && (
        <p className="hint">
          Temperatures for the next 3 days are Tempest&apos;s forecast for your station. A day ahead it has missed by {props.tempest.tempest.toFixed(1)}°, against {props.tempest.corrected.toFixed(1)}° for the public weather. Wind and rain are still the public weather&apos;s.
        </p>
      )}

      {sit ? (
        <SitWeather forecast={forecast} sit={sit} selectedTime={selectedTime} onTimeChange={props.onTimeChange} />
      ) : (
        <HourWeather forecast={forecast} hour={hourAt(forecast, selectedTime)} />
      )}

      <div className="hour-strip" role="list" aria-label="Hourly wind">
        {strip.map((h) => (
          <button
            key={h.time}
            role="listitem"
            className={`hour${h.time === stripHour ? ' active' : ''}`}
            onClick={() => props.onHourPick(h.time)}
            title={`${compassPointOf(h.windFromDeg)} ${Math.round(h.windMph)} mph`}
          >
            <span className="hour-time">{formatHour(h.time)}</span>
            <WindArrow fromDeg={h.windFromDeg} />
            <span className="hour-wind">{Math.round(h.windMph)}</span>
          </button>
        ))}
      </div>

      {ratedStands.length > 0 && (
        <ScentCard
          thermal={props.thermal}
          showThermals={props.showThermals}
          onToggleThermals={props.onToggleThermals}
          ratedStands={ratedStands}
          coneGroups={props.coneGroups}
          onSetConeGroups={props.onSetConeGroups}
        />
      )}

      <StandList
        ratedStands={ratedStands}
        sit={sit}
        sitTimesChanged={props.sitTimesChanged}
        onSitTimes={props.onSitTimes}
        onSitTimesReset={props.onSitTimesReset}
        time={selectedTime}
        onPickStand={props.onPickStand} coneGroups={props.coneGroups} onToggleCones={props.onToggleCones} opportunities={props.opportunities} />

      <section className="sidebar-section stand-test-card">
        <div>
          <h2>Test a stand spot</h2>
          <p className="hint">Drop a spot and the way deer come and go, and see how it would have done with the wind and thermals of the last few Octobers through Decembers.</p>
        </div>
        <button onClick={props.onTestStand}>Test a spot</button>
      </section>

      <p className="hint forecast-source">
        Public weather for {props.place}, from Open-Meteo, updated {updatedMinutes < 1 ? 'just now' : `${updatedMinutes} min ago`}.{' '}
        <button className="link" onClick={props.onRefresh}>
          Refresh
        </button>
      </p>
    </>
  );
}

// The answer first: the best few sits in the next days and which stands fit
// them. Picking one opens it below (weather, charts, every stand rated).
function BestSits(props: { bestSits: BestSit[]; sitId: string | null; hasStands: boolean; onSitChange(sit: Sit): void }) {
  if (!props.bestSits.length) return null;
  return (
    <section className="sidebar-section best-sits">
      <h2>Best sits</h2>
      <ul>
        {props.bestSits.map((b) => (
          <li key={b.sit.id}>
            <button className={`row best-sit${b.sit.id === props.sitId ? ' active' : ''}`} onClick={() => props.onSitChange(b.sit)}>
              <span className="rated-text">
                <span className="row-title">
                  {b.sit.label} <span className="muted">· {b.wind}</span>
                </span>
                <span className="row-detail">
                  {b.good.length
                    ? `Good wind: ${b.good.slice(0, 3).join(', ')}${b.good.length > 3 ? ` and ${b.good.length - 3} more` : ''}`
                    : props.hasStands
                      ? 'No stand has a good wind then'
                      : `Deer activity ${b.label.toLowerCase()}`}
                </span>
              </span>
              <span className={`opportunity score-${scoreTone(b.score)}`} title={`Deer activity: ${b.label}`}>
                {b.score}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!props.hasStands && <p className="hint">Add stands with their good winds to see which one to hunt.</p>}
    </section>
  );
}

// The whole sit: ranges, area graphs, and a slider that moves the scent cones.
function SitWeather({
  forecast,
  sit,
  selectedTime,
  onTimeChange,
}: {
  forecast: Forecast;
  sit: Sit;
  selectedTime: number;
  onTimeChange(time: number): void;
}) {
  const [playing, setPlaying] = useState(false);
  const hours = hoursBetween(forecast, sit.start, sit.end);
  const at = weatherAt(forecast, selectedTime);
  const temps = hours.map((h) => h.tempF);
  const speeds = hours.map((h) => h.windMph);
  const firstWind = compassPointOf(hours[0].windFromDeg);
  const lastWind = compassPointOf(hours[hours.length - 1].windFromDeg);
  const maxGust = Math.max(...hours.map((h) => h.gustMph));
  const maxRain = Math.max(...hours.map((h) => h.precipChance));
  // Whole forecast hours inside the sit, so blended end points aren't counted twice.
  const rainInches = forecast.hours.filter((h) => h.time >= sit.start && h.time < sit.end).reduce((t, h) => t + h.precipIn, 0);
  const day = forecast.days.find((d) => d.sunrise - 6 * HOUR <= sit.peak && sit.peak < d.sunset + 6 * HOUR);
  const pressure = pressureAt(forecast, sit.start);
  const pressureEnd = pressureAt(forecast, sit.end);

  // Play glides the time through the sit, then stops at the end. It runs on
  // the screen's frames and moves by the real time since the last one, so it
  // keeps an even pace however busy the PC is.
  const timeRef = useRef(selectedTime);
  timeRef.current = selectedTime;
  useEffect(() => {
    if (!playing) return;
    const perMs = (sit.end - sit.start) / PLAY_DURATION_MS;
    let frame = 0;
    let last = performance.now();
    let sent = last;
    let time = timeRef.current;
    const tick = (now: number) => {
      time += (now - last) * perMs;
      last = now;
      if (time >= sit.end) {
        onTimeChange(sit.end);
        setPlaying(false);
        return;
      }
      if (now - sent >= PLAY_FRAME_MS) {
        sent = now;
        onTimeChange(time);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, sit.start, sit.end, onTimeChange]);

  // Dragging on any chart moves the time, the same as the slider.
  const scrub = (time: number) => {
    setPlaying(false);
    onTimeChange(Math.min(sit.end, Math.max(sit.start, time)));
  };

  const toChart = (pick: (h: ForecastHour) => number) => hours.map((h) => ({ time: h.time, value: pick(h) }));

  return (
    <div className="weather-card">
      <div className="sit-title">
        <span>{formatClock(sit.start)} – {formatClock(sit.end)}</span>
        {day && (
          <span className="muted">
            Sunrise {formatClock(day.sunrise)} · Sunset {formatClock(day.sunset)}
          </span>
        )}
      </div>

      <dl className="sit-stats">
        <div>
          <dt>Temp</dt>
          <dd>
            {Math.round(Math.min(...temps))}° – {Math.round(Math.max(...temps))}°F
          </dd>
        </div>
        <div>
          <dt>Wind</dt>
          <dd>
            {firstWind === lastWind ? firstWind : `${firstWind} → ${lastWind}`} · {Math.round(Math.min(...speeds))}–
            {Math.round(Math.max(...speeds))} mph
          </dd>
        </div>
        <div>
          <dt>Gusts</dt>
          <dd>up to {Math.round(maxGust)} mph</dd>
        </div>
        <div>
          <dt>Rain</dt>
          <dd>
            {Math.round(maxRain)}% · {rainInches < 0.01 ? 'none expected' : `${rainInches.toFixed(2)} in`}
          </dd>
        </div>
        <div>
          <dt>Pressure</dt>
          <dd>
            {pressure.inHg.toFixed(2)} → {pressureEnd.inHg.toFixed(2)} inHg · {pressure.trend}
          </dd>
        </div>
      </dl>

      <AreaChart title="Temperature" points={toChart((h) => h.tempF)} color={TEMP_COLOR} format={(v) => `${Math.round(v)}°F`} markerTime={selectedTime} onScrub={scrub} />
      <AreaChart
        title="Wind speed"
        points={toChart((h) => h.windMph)}
        color={WIND_COLOR}
        format={(v) => `${Math.round(v)} mph`}
        domain={[0, Math.max(10, Math.ceil(Math.max(...hours.map((h) => h.gustMph)) / 5) * 5)]}
        markerTime={selectedTime}
        onScrub={scrub}
      />
      <div className="wind-track" aria-label="Wind direction through the sit">
        {hours.map((h) => (
          <span key={h.time} title={`${formatClock(h.time)}: ${compassPointOf(h.windFromDeg)}`}>
            <WindArrow fromDeg={h.windFromDeg} size={14} />
          </span>
        ))}
      </div>
      <AreaChart
        title="Rain chance"
        points={toChart((h) => h.precipChance)}
        color={RAIN_COLOR}
        format={(v) => `${Math.round(v)}%`}
        domain={[0, 100]}
        markerTime={selectedTime}
        onScrub={scrub}
      />
      <AreaChart
        title="Pressure"
        points={toChart((h) => inHg(h.pressureHpa))}
        color={PRESSURE_COLOR}
        format={(v) => `${v.toFixed(2)} inHg`}
        minPad={0.02}
        markerTime={selectedTime}
        onScrub={scrub}
      />

      <div className="sit-slider">
        <button
          className="play"
          onClick={() => {
            if (!playing && selectedTime >= sit.end) onTimeChange(sit.start);
            setPlaying(!playing);
          }}
          aria-label={playing ? 'Pause' : 'Play through the sit'}
          title={playing ? 'Pause' : 'Play through the sit'}
        >
          <Icon name={playing ? 'pause' : 'play'} size={16} />
        </button>
        <input
          type="range"
          min={sit.start}
          max={sit.end}
          step={60_000}
          value={Math.min(sit.end, Math.max(sit.start, selectedTime))}
          onChange={(e) => {
            setPlaying(false);
            onTimeChange(Number(e.target.value));
          }}
          aria-label="Time during the sit"
        />
      </div>
      <p className="slider-readout">
        <strong>{formatClock(selectedTime)}</strong> · {compassPointOf(at.windFromDeg)} {Math.round(at.windMph)} mph ·{' '}
        {Math.round(at.tempF)}°F
        <span className="muted"> · drag here or on any chart to move the time</span>
      </p>
    </div>
  );
}

// What the family's own station reads, ahead of the forecast for the same time.
function MeasuredNow({ name, reading: r, hours, pressure, forecast, now }: { name: string; reading: StationNow; hours: StationHour[]; pressure: StationPressure | null; forecast: Forecast; now: number }) {
  const expected = weatherAt(forecast, now);
  return (
    <div className="weather-card measured-now">
      <div className="sit-title">
        <span>Measured now</span>
        <span className="muted">
          {name}, {agoText(r.time, now)}
        </span>
      </div>
      <StationAlerts reading={r} hours={hours} now={now} />
      <div className="weather-grid">
        {r.tempF !== null && <span>{Math.round(r.tempF)}°F</span>}
        {r.humidity !== null && <span>{r.humidity}% humidity</span>}
        {r.rainTodayIn !== null && <span>{r.rainTodayIn.toFixed(2)} in rain today</span>}
        {pressure && <span>{stationPressureText(pressure)}</span>}
      </div>
      {r.windMph !== null && (
        <p className="hint">
          Wind at your station: {r.windMph < 0.5 ? 'calm' : `${r.windFromDeg === null ? '' : `${compassPointOf(r.windFromDeg)} `}${Math.round(r.windMph)} mph`}
          {r.gustMph !== null && r.gustMph >= 1 ? `, gusts ${Math.round(r.gustMph)}` : ''}. Public weather: {compassPointOf(expected.windFromDeg)} {Math.round(expected.windMph)} mph. Stand picks use the public weather's wind.
        </p>
      )}
    </div>
  );
}

// A single hour picked from the strip.
function HourWeather({ forecast, hour }: { forecast: Forecast; hour: ForecastHour }) {
  const pressure = pressureAt(forecast, hour.time);
  const day = forecast.days.find((d) => d.sunrise - 6 * HOUR <= hour.time && hour.time < d.sunset + 6 * HOUR);
  return (
    <div className="weather-card">
      <div className="weather-main">
        <WindArrow fromDeg={hour.windFromDeg} size={40} />
        <div>
          <div className="weather-wind">
            {compassPointOf(hour.windFromDeg)} wind · {Math.round(hour.windMph)} mph
          </div>
          <div className="muted">
            Gusts {Math.round(hour.gustMph)} mph · {new Date(hour.time).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' })}
          </div>
        </div>
      </div>
      <div className="weather-grid">
        <span>{Math.round(hour.tempF)}°F</span>
        <span>{Math.round(hour.precipChance)}% rain</span>
        <span>{Math.round(hour.humidity)}% humidity</span>
        <span>{formatPressure(pressure)}</span>
        {day && <span>Sunrise {formatClock(day.sunrise)}</span>}
        {day && <span>Sunset {formatClock(day.sunset)}</span>}
      </div>
    </div>
  );
}

function StandList({
  ratedStands,
  sit,
  sitTimesChanged,
  onSitTimes,
  onSitTimesReset,
  time,
  onPickStand,
  coneGroups,
  onToggleCones,
  opportunities,
}: {
  ratedStands: RatedStand[];
  sit: Sit | null;
  sitTimesChanged: boolean;
  onSitTimes(start: number, end: number): void;
  onSitTimesReset(): void;
  time: number;
  onPickStand(id: string): void;
  coneGroups: StandRating[];
  onToggleCones(group: StandRating): void;
  opportunities: Record<string, Opportunity>;
}) {
  if (ratedStands.length === 0) return <p className="empty">Add stands with their good winds to get recommendations.</p>;
  return (
    <>
      {sit ? (
        <>
          <h2 className="stand-picks-head">Stand picks</h2>
          <div className="sit-times">
            <TimeStepper
              label="Start"
              time={sit.start}
              onStep={(dir) => {
                const start = stepTime(sit.start, dir);
                if (sit.end - start >= MIN_SIT_MS) onSitTimes(start, sit.end);
              }}
              canUp={sit.end - stepTime(sit.start, 1) >= MIN_SIT_MS}
            />
            <span className="sit-times-dash" aria-hidden>
              –
            </span>
            <TimeStepper
              label="End"
              time={sit.end}
              onStep={(dir) => {
                const end = stepTime(sit.end, dir);
                if (end - sit.start >= MIN_SIT_MS) onSitTimes(sit.start, end);
              }}
              canDown={stepTime(sit.end, -1) - sit.start >= MIN_SIT_MS}
            />
          </div>
          {sitTimesChanged && (
            <button className="link sit-times-reset" onClick={onSitTimesReset}>
              Back to the usual times
            </button>
          )}
          <p className="hint stand-picks-note">Rated through the whole hunt; change the times to match yours. The bar under each stand shows when it's good, maybe or bad; the line is the slider's time.</p>
        </>
      ) : (
        <h2 className="stand-picks-head">Stand picks for {formatClock(time)}</h2>
      )}
      {GROUPS.map((group) => {
        const items = ratedStands.filter((r) => r.rating === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="sidebar-section">
            <h2 className="group-head">
              <span>
                {RATING_LABELS[group]} <span className="count">{items.length}</span>
              </span>
              <button
                className={`cone-toggle${coneGroups.includes(group) ? ' on' : ''}`}
                aria-pressed={coneGroups.includes(group)}
                onClick={() => onToggleCones(group)}
                title={`Show scent cones for every ${RATING_LABELS[group].toLowerCase()} stand`}
              >
                Cones
              </button>
            </h2>
            <ul>
              {items.map((r) => (
                <li key={r.stand.id}>
                  <button className="row rated" onClick={() => onPickStand(r.stand.id)}>
                    <span className={`swatch rating-${r.rating}`} />
                    <span className="rated-text">
                      <span className="row-title">{r.stand.name}</span>
                      {r.sit && sit && <SitStrip summary={r.sit} sit={sit} time={time} />}
                      {r.windRating !== 'unset' && (
                        <span className="verdicts">
                          {r.sit && <span className="verdict-at">At {formatClock(time)}</span>}
                          <span className={`verdict v-${r.windRating}`}>Wind {WIND_WORDS[r.windRating]}</span>
                          {r.thermal && r.thermal.phase !== undefined && !r.thermal.reason.startsWith('Thermals: terrain') && (
                            <span className={`verdict v-${r.thermal.rating}`} title={r.thermal.rating === 'weak' ? 'The wind is strong enough that thermals only bend the scent' : undefined}>
                              Thermals {THERMAL_RATING_LABELS[r.thermal.rating].toLowerCase()}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="row-detail">{r.sit ? r.sit.summary : r.reason}</span>
                      {r.thermal && !r.reason.startsWith('Thermals') && <span className="row-detail thermal-note">{r.thermal.reason}</span>}
                    </span>
                    {opportunities[r.stand.id] && (
                      <span className={`opportunity score-${scoreTone(opportunities[r.stand.id].score)}`} title={`Hunting Opportunity: ${opportunities[r.stand.id].label}${opportunities[r.stand.id].why ? ` (${opportunities[r.stand.id].why})` : ''}`}>
                        {opportunities[r.stand.id].score}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

// The shortest hunt the times can be set to.
const MIN_SIT_MS = 30 * 60_000;

const STEP_MS = 15 * 60_000;

// The next quarter hour up or down: 5:58 goes to 6:00 or 5:45, 6:15 to 6:30 or 6:00.
function stepTime(time: number, dir: 1 | -1): number {
  const offset = new Date(time).getTimezoneOffset() * 60_000;
  const local = time - offset;
  const snapped = dir === 1 ? Math.floor(local / STEP_MS) * STEP_MS + STEP_MS : Math.ceil(local / STEP_MS) * STEP_MS - STEP_MS;
  return snapped + offset;
}

// A time with up and down arrows, a quarter hour a tap.
function TimeStepper(props: { label: string; time: number; onStep(dir: 1 | -1): void; canUp?: boolean; canDown?: boolean }) {
  const { canUp = true, canDown = true } = props;
  return (
    <div className="time-stepper" role="group" aria-label={`${props.label} time`}>
      <span className="time-stepper-text">
        <span className="time-stepper-label">{props.label}</span>
        <strong>{formatClock(props.time)}</strong>
      </span>
      <span className="time-stepper-arrows">
        <button onClick={() => props.onStep(1)} disabled={!canUp} aria-label={`${props.label} 15 minutes later`} title="15 minutes later">
          <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden>
            <path d="M1.5 6.5 6 2l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button onClick={() => props.onStep(-1)} disabled={!canDown} aria-label={`${props.label} 15 minutes earlier`} title="15 minutes earlier">
          <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden>
            <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </span>
    </div>
  );
}

// A stand through the sit: a bar colored by its rating over time, with a line
// at the slider's time.
function SitStrip({ summary, sit, time }: { summary: SitSummary; sit: Sit; time: number }) {
  const total = Math.max(1, sit.end - sit.start);
  const at = Math.min(1, Math.max(0, (time - sit.start) / total));
  return (
    <span className="sit-strip" aria-label={summary.summary}>
      {summary.stretches.map((s) => (
        <span
          key={s.start}
          className={`sit-strip-part rating-${s.rating}`}
          style={{ width: `${((s.end - s.start) / total) * 100}%` }}
          title={`${formatClock(s.start)} – ${formatClock(s.end)}: ${RATING_LABELS[s.rating]}. ${s.reason}`}
        />
      ))}
      <span className="sit-strip-now" style={{ left: `${at * 100}%` }} />
    </span>
  );
}

// Low, moderate, high or very high, for colors.
function scoreTone(score: number): string {
  return score >= 75 ? 'vhigh' : score >= 55 ? 'high' : score >= 35 ? 'mid' : 'low';
}

const DAYS_SHOWN = 10;

// The next ten days as little calendar pages, each with its morning and evening sit.
function DayCards({
  forecast,
  sits,
  sitId,
  activity,
  onSitChange,
}: {
  forecast: Forecast;
  sits: Sit[];
  sitId: string | null;
  activity: Record<string, WindowScore>;
  onSitChange(sit: Sit): void;
}) {
  const now = Date.now();
  const first = todayIndex(forecast, now);
  const days = forecast.days.slice(first, first + DAYS_SHOWN);
  const nowSit = sits.find((s) => s.id === 'now');
  return (
    <div className="day-pick">
      {nowSit && (
        <button className={`now-chip${sitId === 'now' ? ' active' : ''}`} onClick={() => onSitChange(nowSit)}>
          Right now
        </button>
      )}
      <div className="day-cards">
        {days.map((day, i) => {
          const date = new Date(day.sunrise);
          const halves = (['am', 'pm'] as const).map((half) => ({ half, sit: sits.find((s) => s.id === `${day.date}-${half}`) ?? null }));
          const scores = halves.map((h) => (h.sit ? activity[h.sit.id] : undefined)).filter((x): x is WindowScore => Boolean(x));
          const best = scores.length ? Math.max(...scores.map((x) => x.score)) : null;
          const picked = halves.some((h) => h.sit?.id === sitId);
          return (
            <div key={day.date} className={`day-card${picked ? ' active' : ''}`}>
              <div className="day-card-head">
                <span className="day-card-name">{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                <span className="day-card-date">
                  <small>{date.toLocaleDateString(undefined, { month: 'short' })}</small>
                  {date.getDate()}
                </span>
              </div>
              <div className="day-card-best" title="The day's best window">
                {best === null ? '–' : best}
                <small>{best === null ? '' : 'day'}</small>
              </div>
              {halves.map(({ half, sit }) => {
                const score = sit ? activity[sit.id] : undefined;
                return (
                  <button
                    key={half}
                    className={`day-half${sit && sit.id === sitId ? ' active' : ''}${score ? ` score-${scoreTone(score.score)}` : ''}`}
                    disabled={!sit}
                    onClick={() => sit && onSitChange(sit)}
                    title={sit ? `${sit.label}: ${score ? `deer activity ${score.score} (${score.label})` : ''}` : 'Already past'}
                  >
                    <span>{half.toUpperCase()}</span>
                    <strong>{sit ? (score ? score.score : '·') : 'past'}</strong>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The picked sit's Deer Activity Projection: score, confidence, why, and the rut setting.
function ActivityCard({
  score,
  sit,
  evidence,
  rutPeak,
  onRutPeakChange,
}: {
  score: WindowScore;
  sit: Sit;
  evidence: { daylightBucks: number; newest: number | null; taggedOnly: boolean } | null;
  rutPeak: string | undefined;
  onRutPeakChange(peak: string): void;
}) {
  const [editingPeak, setEditingPeak] = useState(false);
  const peak = rutPeak ?? DEFAULT_RUT_PEAK;
  const [month, day] = peak.split('-').map(Number);
  const { up, down } = drivers(score);
  const phase = rutPhase(sit.peak, peak);
  const ageHours = evidence?.newest ? Math.round((Date.now() - evidence.newest) / 3600_000) : null;
  return (
    <div className={`activity-card score-${scoreTone(score.score)}`}>
      <div className="activity-head">
        <div>
          <div className="activity-title">Deer activity · {sit.label}</div>
          <div className="activity-score">
            {score.score}
            <small> / 100 · {score.label}</small>
          </div>
        </div>
        <span className={`confidence confidence-${score.confidence.toLowerCase()}`} title={score.confidenceWhy}>
          {score.confidence} confidence
        </span>
      </div>
      <div className="activity-bar">
        <span style={{ width: `${score.score}%` }} />
      </div>

      <div className="activity-why">
        {up.length > 0 && (
          <ul className="drivers up">
            {up.map((p) => (
              <li key={p.part}>
                <strong>{p.name}</strong> {p.why}
              </li>
            ))}
          </ul>
        )}
        {down.length > 0 && (
          <ul className="drivers down">
            {down.map((p) => (
              <li key={p.part}>
                <strong>{p.name}</strong> {p.why}
              </li>
            ))}
          </ul>
        )}
        {score.missing.map((m) => (
          <p key={m.name} className="hint">
            <strong>{m.name}</strong> left out: {m.why}
          </p>
        ))}
      </div>

      {evidence && evidence.newest !== null && (
        <p className="hint">
          {evidence.daylightBucks > 0 ? `Your cameras caught ${evidence.daylightBucks} daylight buck visit${evidence.daylightBucks === 1 ? '' : 's'} in the last 48 hours. ` : ''}
          Newest camera photo: {ageHours! < 1 ? 'under an hour' : ageHours! < 48 ? `${ageHours} hours` : `${Math.round(ageHours! / 24)} days`} old.
          {!evidence.taggedOnly && ' No photos tagged as deer yet, so animal photos are counted.'}
        </p>
      )}

      <div className="rut-row">
        <span>
          {phase.name} · rut peak {MONTHS[month - 1]} {day}
        </span>
        {editingPeak ? (
          <input
            type="date"
            aria-label="Rut peak date"
            defaultValue={`${new Date().getFullYear()}-${peak}`}
            onChange={(e) => {
              if (e.target.value) {
                onRutPeakChange(e.target.value.slice(5));
                setEditingPeak(false);
              }
            }}
            onBlur={() => setEditingPeak(false)}
            autoFocus
          />
        ) : (
          <button className="link" onClick={() => setEditingPeak(true)} title="The local peak of breeding; the score's season curve centers on it">
            Change
          </button>
        )}
      </div>
      <p className="hint activity-note">An estimate of how active deer are likely to be, not the chance of seeing one. It uses the public weather, your weather station if it’s close by, and the rut date, not your cameras or hunt logs. Stand numbers below are Hunting Opportunity: activity plus wind, scent and conditions at that stand.</p>
    </div>
  );
}

// Scent Impact: every stand's cone and where thermals carry it, side by side,
// with what the thermals are doing at the picked time, and How it Works.
function ScentCard(props: {
  thermal: ThermalState | null;
  showThermals: boolean;
  onToggleThermals(): void;
  ratedStands: RatedStand[];
  coneGroups: StandRating[];
  onSetConeGroups(groups: StandRating[]): void;
}) {
  const { thermal, coneGroups } = props;
  const present = GROUPS.filter((g) => props.ratedStands.some((r) => r.rating === g));
  const allOn = present.length > 0 && present.every((g) => coneGroups.includes(g));
  const [howOpen, setHowOpen] = useState(false);
  return (
    <section className={`sidebar-section scent-card${thermal ? ` thermal-card thermal-${thermal.phase}` : ''}`}>
      <h2>Scent Impact</h2>
      <div className="scent-toggles">
        <button
          className={`cone-toggle${allOn ? ' on' : ''}`}
          aria-pressed={allOn}
          onClick={() => props.onSetConeGroups(allOn ? [] : present)}
          title={allOn ? 'Hide every scent cone' : 'Show the scent cone for every stand'}
        >
          Scent cones
        </button>
        {thermal && (
          <button
            className={`cone-toggle thermal-toggle${props.showThermals ? ' on' : ''}`}
            aria-pressed={props.showThermals}
            onClick={props.onToggleThermals}
            title="Show where thermals carry scent from stands with a cone on the map"
          >
            Thermal paths
          </button>
        )}
      </div>
      {thermal && <ThermalNow thermal={thermal} />}
      <button className="link how-it-works-button" onClick={() => setHowOpen(true)}>
        How it Works
      </button>
      {howOpen && <HowItWorks onClose={() => setHowOpen(false)} />}
    </section>
  );
}

// How the scent cones, thermals and wind are worked out, in plain words, with
// the numbers the hub actually uses (src/lib/scent.ts and src/lib/thermals.ts).
function HowItWorks(props: { onClose(): void }) {
  useEscape(true, props.onClose);
  return createPortal(
    <div className="soil-window-backdrop" role="dialog" aria-label="How scent and thermals work" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="soil-window how-window">
        <header className="soil-window-head">
          <h2>How it Works</h2>
          <button className="icon" onClick={props.onClose} title="Close" aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="how-window-body">
          <section>
            <h3>Two things move your scent</h3>
            <p>
              <strong>Wind</strong> pushes scent downwind in a wedge. <strong>Thermals</strong> are slow drifts of air up or down slopes as the ground warms and cools. When the wind
              is light, thermals steer the scent along the land. When the wind blows, the wind wins.
            </p>
          </section>

          <section>
            <h3>Scent cones (the wind)</h3>
            <ul>
              <li>Each cone is the ground downwind of a stand where a deer could smell you, using the forecast wind for the picked time.</li>
              <li>Steady wind carries scent farther and tighter: the cone is about 125 m plus 12½ m for every mph, up to 300 m (330 yd), and 30° wide.</li>
              <li>Gusty wind (gusts well over the steady wind) spreads it to about 45° wide.</li>
              <li>Under 3 mph scent pools and swirls, so the cone is short (75 m) and wide (90°).</li>
              <li>The middle of the cone is darker: that's where scent is strongest.</li>
            </ul>
          </section>

          <section>
            <h3>Thermals (the sun on the ground)</h3>
            <ul>
              <li>
                <strong>Falling:</strong> in the evening, at night and early morning the ground cools, and the air on it sinks and drains downhill into draws and bottoms. Hunt
                above where deer travel.
              </li>
              <li>
                <strong>Rising:</strong> once the sun warms the ground enough, air flows up the slopes toward the ridges. Hunt below where deer travel.
              </li>
              <li>
                <strong>Switching:</strong> in between, the air swirls and scent goes every way for a while, usually an hour or two after sunrise and before sunset.
              </li>
              <li>
                The switch is worked out from the sunshine forecast for each hour (Open-Meteo), so a cloudy morning turns over later than a clear one. On flat ground on a clear
                November day, it turns uphill about 1½ hours after sunrise, stops rising about 1¼ hours before sunset and drains downhill soon after.
              </li>
              <li>
                Which way a slope faces changes that: an east slope warms and turns uphill earlier in the morning, a west slope stays warm later in the afternoon, and a steep
                north slope in winter may barely turn at all. Each stand uses the slope under it from the lidar.
              </li>
            </ul>
          </section>

          <section>
            <h3>When wind beats thermals</h3>
            <table className="how-table">
              <tbody>
                <tr>
                  <th>Under 5 mph</th>
                  <td>Thermals lead. Scent follows the slope.</td>
                </tr>
                <tr>
                  <th>5 to 12 mph</th>
                  <td>Both matter. The more the wind, the less the thermals steer.</td>
                </tr>
                <tr>
                  <th>Over 12 mph</th>
                  <td>The wind carries the scent; thermals only bend it a little.</td>
                </tr>
              </tbody>
            </table>
            <p>
              Thermals are called <strong>strong</strong>, <strong>moderate</strong> or <strong>weak</strong> from how hard the sun or the cooling drives them (clear nights
              drain hardest) against the wind they're up against.
            </p>
            <p>
              <strong>Shelter:</strong> the forecast wind is for open ground. A stand with higher ground upwind of it (a ridge between it and the wind, or the wall of a hollow
              it's in, checked out to 300 m on the lidar) feels as little as a quarter of that wind, so thermals can still lead there on a windy day. The stand's note says
              when that happens.
            </p>
          </section>

          <section>
            <h3>Thermal paths</h3>
            <ul>
              <li>Starting at each stand, the path follows the lidar ground in small steps: down the steepest slope when falling, up it when rising.</li>
              <li>The wind bends the path as much as it outweighs the thermals. When it stops them altogether, the note says the wind leads and no path is drawn.</li>
              <li>The path ends where scent pools in a low spot, tops out on a ridge, or after about 320 m.</li>
              <li>
                Scent spreads as it drifts, so the widening band counts, not just its middle. If it runs into a bedding area or sanctuary while thermals are strong enough to
                matter, the stand is rated Bad for that time. If only the band&apos;s thin edge brushes one, a Good stand becomes a Maybe.
              </li>
              <li>
                <strong>Pooling</strong> means scent isn&apos;t going anywhere: on flat ground or in a bottom it settles around the stand.
              </li>
            </ul>
          </section>

          <section>
            <h3>How sure is this?</h3>
            <p>
              Uphill air in the day and downhill air at night is well known mountain weather (scientists call them anabatic and katabatic winds), and it's the same thing
              hunters notice in the field. The hub's numbers (when it switches, the 5 and 12 mph lines, cone sizes) are rules of thumb built on that, not a full air
              simulation. It doesn't see trees, brush or swirls around a field edge, and the forecast wind is for open ground, so treat the map as a guide. Check the wind at
              the stand with a puffer or milkweed before you climb.
            </p>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Which way thermals run at the picked time, and what that means for a stand.
function ThermalNow({ thermal }: { thermal: ThermalState }) {
  const advice =
    thermal.phase === 'switching'
      ? 'Air is changing direction; scent swirls around the stand for a while.'
      : thermal.strength === 'weak'
        ? null
        : thermal.phase === 'falling'
          ? 'Scent sinks and drains downhill into draws and bottoms. Hunt above where deer travel.'
          : 'Scent rises up the slopes toward the ridges. Hunt below where deer travel.';
  return (
    <div className="thermal-now-block">
      <p
        className="thermal-now"
        title="Strength is for open ground; a stand tucked below a ridge or in a hollow out of the wind feels thermals more, and its note says so."
      >
        Thermals: {thermalSummary(thermal)}
      </p>
      {advice && <p className="hint">{advice}</p>}
    </div>
  );
}
