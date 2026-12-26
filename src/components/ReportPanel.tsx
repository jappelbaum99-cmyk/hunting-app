import { useState, type CSSProperties, type ReactNode } from 'react';

import { HarvestCard } from '@/components/HarvestCard';
import { ConfirmDelete } from '@/components/ConfirmDelete';
import { Icon } from '@/components/Icon';
import { addHarvest, harvestsOf, newHarvest, withHarvest } from '@/lib/harvests';
import { compassPointOf } from '@/lib/standRating';
import { BEHAVIORS, DEER_KINDS, fromDateTimeInputs, headingBetween, inOutLabel, MAX_YARDS, whereLabel, HEADINGS, newSighting, sightingSummary, toDateInput, toTimeInput } from '@/lib/reports';
import type { DeerBehavior, DeerKind, Harvest, HuntReport, MapMarker, MarkerType, Sighting } from '@/types/models';

interface ReportPanelProps {
  report: HuntReport;
  stands: MapMarker[];
  // 'loading' while weather is being fetched; an error message if it failed.
  weatherStatus: 'idle' | 'loading' | string;
  onChange(report: HuntReport): void;
  onFillWeather(): void;
  // Types a new spot can become (stand, blind, platform, hunting-location custom pins).
  spotTypes: { id: MarkerType; label: string }[];
  onMakeStand(type: MarkerType): void;
  onPlaceSighting(sightingId: string): void;
  // A stand was picked: the map moves to it.
  onStandPicked(id: string | null): void;
  // This hub's hunter name (from the camp), filled in on a new harvest.
  hunterName: string | null;
  onDelete(): void;
  onZoom(): void;
  onClose(): void;
}

export function ReportPanel(props: ReportPanelProps) {
  const { report, stands, onChange } = props;
  const set = (patch: Partial<HuntReport>) => onChange({ ...report, ...patch });
  const setSighting = (id: string, patch: Partial<Sighting>) =>
    set({ sightings: report.sightings.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const date = toDateInput(report.start);
  const w = report.weather;
  const harvests = harvestsOf(report);
  // A harvest logged on its own keeps its hunt on the same day and time.
  const setHarvest = (id: string, patch: Partial<Harvest>) => {
    const next = withHarvest(report, id, patch);
    onChange(report.harvestOnly && patch.time ? { ...next, start: patch.time, end: patch.time } : next);
  };

  return (
    <aside className="detail-panel">
      <header className="detail-header">
        <h2>{report.harvestOnly ? 'Harvest' : 'Hunt report'}</h2>
        <button className="icon" onClick={props.onClose} title="Close (Esc)">
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="detail-body">
        <Field label={report.harvestOnly ? 'Where (stand)' : 'Stand'}>
          <select
            value={report.standId ?? ''}
            onChange={(e) => {
              set({ standId: e.target.value || null });
              props.onStandPicked(e.target.value || null);
            }}
          >
            <option value="">{report.spot ? 'New spot (not a stand yet)' : 'No stand (still hunting, walking…)'}</option>
            {stands.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>

        {report.spot && !report.standId && <NewSpot report={report} spotTypes={props.spotTypes} onName={(name) => set({ spot: { ...report.spot!, name } })} onMakeStand={props.onMakeStand} />}

        {report.harvestOnly ? (
          <p className="hint">Logged as a harvest only, so it isn't counted as a hunt.</p>
        ) : (
        <>
        <div className="range-row">
          <Field label="Date">
            <input
              type="date"
              value={date}
              onChange={(e) =>
                set({
                  start: fromDateTimeInputs(e.target.value, toTimeInput(report.start)),
                  end: report.end ? fromDateTimeInputs(e.target.value, toTimeInput(report.end)) : null,
                })
              }
            />
          </Field>
        </div>
        <div className="range-row">
          <Field label="In">
            <input type="time" value={toTimeInput(report.start)} onChange={(e) => set({ start: fromDateTimeInputs(date, e.target.value) })} />
          </Field>
          <Field label="Out">
            <input
              type="time"
              value={report.end ? toTimeInput(report.end) : ''}
              onChange={(e) => set({ end: e.target.value ? fromDateTimeInputs(date, e.target.value) : null })}
            />
          </Field>
        </div>
        </>
        )}

        <Field label={report.harvestOnly ? 'Weather' : 'Weather when you went in'}>
          {w ? (
            <div className="report-weather">
              <span>
                {compassPointOf(w.windFromDeg)} wind {w.windMph} mph (gusts {w.gustMph}){w.station && <span className="muted"> · public weather</span>}
              </span>
              <span className="muted">
                {w.tempF}°F · {w.precipChance}% rain
                {w.pressureInHg ? ` · ${w.pressureInHg.toFixed(2)} inHg${w.pressureTrend ? `, ${w.pressureTrend}` : ''}` : ''}
              </span>
              {w.station && (
                <span className="muted">
                  {w.station.name} measured{w.station.lowF !== null && w.station.highF !== null ? ` ${w.station.lowF} to ${w.station.highF}°F` : ''}
                  {w.station.windMph !== null && `, ${w.station.windFromDeg !== null && w.station.windMph > 0 ? `${compassPointOf(w.station.windFromDeg)} ` : ''}${w.station.windMph} mph${w.station.gustMph !== null ? ` (gusts ${w.station.gustMph})` : ''}`}, {w.station.rainIn.toFixed(2)} in rain
                </span>
              )}
            </div>
          ) : (
            <p className="hint">Not filled in yet.</p>
          )}
          <button onClick={props.onFillWeather} disabled={props.weatherStatus === 'loading'}>
            {props.weatherStatus === 'loading' ? 'Getting weather…' : w ? 'Refresh weather' : 'Fill in weather'}
          </button>
          {props.weatherStatus !== 'idle' && props.weatherStatus !== 'loading' && <p className="hint warn">{props.weatherStatus}</p>}
        </Field>

        {!report.harvestOnly && (
        <Field label={`Seen · ${sightingSummary(report)}`}>
          <ul className="sightings">
            {report.sightings.map((s) => (
              <SightingCard
                key={s.id}
                sighting={s}
                onChange={(patch) => setSighting(s.id, patch)}
                onPlace={() => props.onPlaceSighting(s.id)}
                onRemove={() => set({ sightings: report.sightings.filter((x) => x.id !== s.id) })}
              />
            ))}
          </ul>
          <button
            className="primary"
            onClick={() => set({ sightings: [...report.sightings, newSighting(new Date(Math.min(Date.now(), Date.parse(report.end ?? report.start) || Date.now())).toISOString())] })}
          >
            + Add deer
          </button>
        </Field>
        )}

        <Field label={harvests.length ? `Harvested · ${harvests.length}` : 'Harvested'}>
          {harvests.length > 0 && (
            <ul className="sightings">
              {harvests.map((h) => (
                <HarvestCard
                  key={h.id}
                  harvest={h}
                  sightings={report.sightings}
                  onChange={(patch) => setHarvest(h.id, patch)}
                  onRemove={() => setHarvest(h.id, { deletedAt: new Date().toISOString() })}
                />
              ))}
            </ul>
          )}
          <button className="harvest-add" onClick={() => onChange(addHarvest(report, newHarvest(report, { hunter: report.loggedBy ?? props.hunterName })))}>
            + We got one on this hunt
          </button>
        </Field>

        <Field label="Notes">
          <textarea rows={4} value={report.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
        </Field>
        {report.source === 'phone' && <p className="hint">Logged on the phone{report.loggedBy ? ` by ${report.loggedBy}` : ''}.</p>}
      </div>

      <footer className="detail-footer">
        <button onClick={props.onZoom}>Zoom to</button>
        <ConfirmDelete question="Delete this hunt report?" onDelete={props.onDelete} />
      </footer>
    </aside>
  );
}

function SightingCard(props: { sighting: Sighting; onChange(patch: Partial<Sighting>): void; onPlace(): void; onRemove(): void }) {
  const { sighting: s, onChange } = props;
  // Moving either end of the in-and-out line turns the deer to match it.
  const setCameIn = (fromStand: Sighting['fromStand']) =>
    onChange({ fromStand, lat: null, lng: null, ...(s.wentTo ? { headingDeg: headingBetween(fromStand ?? null, s.wentTo) } : {}) });
  const setWentTo = (wentTo: Sighting['wentTo']) =>
    onChange({ wentTo, ...(wentTo ? { headingDeg: headingBetween(s.fromStand ?? null, wentTo) } : s.cameFrom ? { headingDeg: headingBetween(s.cameFrom, s.fromStand ?? { bearingDeg: 0, yards: 0 }) } : {}) });
  // With no went-to spot, where it was first seen sets the way it was heading.
  const setCameFrom = (cameFrom: Sighting['cameFrom']) =>
    onChange({ cameFrom, ...(cameFrom && !s.wentTo ? { headingDeg: headingBetween(cameFrom, s.fromStand ?? { bearingDeg: 0, yards: 0 }) } : {}) });
  const date = toDateInput(s.time);
  return (
    <li className="sighting">
      <div className="sighting-top">
        <div className="kind-chips">
          {(Object.keys(DEER_KINDS) as DeerKind[]).map((kind) => (
            <button
              key={kind}
              className={s.kind === kind ? 'active' : ''}
              style={{ '--deer': DEER_KINDS[kind].color } as CSSProperties}
              onClick={() => onChange({ kind, ...(kind !== 'buck' ? { buckName: null, antlerPoints: null } : {}), ...(kind !== 'other' && s.kind === 'other' ? { notes: null } : {}) })}
            >
              {!DEER_KINDS[kind].deer && <Icon name={DEER_KINDS[kind].icon} size={14} />}
              {DEER_KINDS[kind].label}
            </button>
          ))}
        </div>
        <button className="icon" title="Remove" aria-label="Remove sighting" onClick={props.onRemove}>
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="range-row">
        <label className="count">
          <span className="field-label">How many</span>
          <span className="stepper">
            <button onClick={() => onChange({ count: Math.max(1, s.count - 1) })} aria-label="Fewer">
              <Icon name="minus" size={14} />
            </button>
            <strong>{s.count}</strong>
            <button onClick={() => onChange({ count: s.count + 1 })} aria-label="More">
              <Icon name="plus" size={14} />
            </button>
          </span>
        </label>
        <label>
          <span className="field-label">Time</span>
          <input type="time" value={toTimeInput(s.time)} onChange={(e) => onChange({ time: fromDateTimeInputs(date, e.target.value) })} />
        </label>
      </div>

      {s.kind === 'other' && (
        <label>
          <span className="field-label">What was it</span>
          <input type="text" placeholder="e.g. coyote" value={s.notes ?? ''} onChange={(e) => onChange({ notes: e.target.value || null })} />
        </label>
      )}

      {s.kind === 'buck' && (
        <div className="range-row">
          <label>
            <span className="field-label">Which buck</span>
            <input type="text" placeholder="e.g. Big 8" value={s.buckName ?? ''} onChange={(e) => onChange({ buckName: e.target.value || null })} />
          </label>
          <label className="points">
            <span className="field-label">Points</span>
            <input
              type="number"
              min={0}
              value={s.antlerPoints ?? ''}
              onChange={(e) => onChange({ antlerPoints: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
            />
          </label>
        </div>
      )}

      <div className="field-label">Heading</div>
      <div className="wind-picker heading-picker">
        {HEADINGS.map((h) => (
          <button
            key={h.point}
            className={`wind wind-${h.point}${s.headingDeg === h.deg ? ' active' : ''}`}
            onClick={() => onChange({ headingDeg: s.headingDeg === h.deg ? null : h.deg })}
            title={`Heading ${h.point}`}
          >
            {h.point}
          </button>
        ))}
        <span className="heading-center" title={s.headingDeg === null ? 'Not moving / unknown' : undefined}>
          {s.headingDeg === null ? (
            '•'
          ) : (
            <span style={{ display: 'inline-grid', transform: `rotate(${s.headingDeg}deg)` }}>
              <Icon name="arrow" size={18} />
            </span>
          )}
        </span>
      </div>

      <label>
        <span className="field-label">Doing</span>
        <select value={s.behavior ?? ''} onChange={(e) => onChange({ behavior: (e.target.value || null) as DeerBehavior | null })}>
          <option value="">Not noted</option>
          {(Object.keys(BEHAVIORS) as DeerBehavior[]).map((b) => (
            <option key={b} value={b}>
              {BEHAVIORS[b]}
            </option>
          ))}
        </select>
      </label>

      <label>
        <span className="field-label">Note</span>
        <input type="text" placeholder="e.g. came from the creek" value={s.comment ?? ''} onChange={(e) => onChange({ comment: e.target.value || null })} />
      </label>

      <SpotFields label="First saw it (from the stand)" none="Not noted" value={s.cameFrom ?? null} onChange={setCameFrom} />
      <SpotFields label="Closest it got (from the stand)" none="At the stand" value={s.fromStand ?? null} onChange={setCameIn} />
      <SpotFields label="Went to (from the stand)" none="Not noted" value={s.wentTo ?? null} onChange={setWentTo} />

      <div className="sighting-where">
        <span className="muted">
          {s.lat !== null ? 'Placed on the map (overrides distance)' : inOutLabel(s) ? `${inOutLabel(s)} of the stand` : whereLabel(s) ? `${whereLabel(s)} of the stand` : 'Shown at the stand'}
        </span>
        <button className="link" onClick={props.onPlace}>
          {s.lat !== null || s.fromStand ? 'Redraw on map' : 'Draw on map'}
        </button>
        {s.lat !== null && (
          <button className="link" onClick={() => onChange({ lat: null, lng: null })}>
            Back to stand
          </button>
        )}
      </div>
    </li>
  );
}

// A spot as distance and direction from the stand: where a deer came in, or went.
function SpotFields(props: { label: string; none: string; value: Sighting['wentTo']; onChange(next: Sighting['wentTo']): void }) {
  // What's typed in the distance box, kept while editing so it can be cleared and retyped.
  const [yardsText, setYardsText] = useState<string | null>(null);
  const { value } = props;
  return (
    <>
      <div className="field-label">{props.label}</div>
      <div className="range-row from-stand">
        <label>
          <span className="field-label">Distance (yd)</span>
          <input
            type="number"
            min={1}
            max={MAX_YARDS}
            placeholder="e.g. 140"
            value={yardsText ?? (value ? String(Math.round(value.yards)) : '')}
            onChange={(e) => {
              setYardsText(e.target.value);
              const yards = Number(e.target.value);
              if (e.target.value === '' || !(yards >= 1)) return;
              props.onChange({ bearingDeg: value?.bearingDeg ?? 0, yards: Math.min(MAX_YARDS, Math.round(yards)) });
            }}
            onBlur={() => setYardsText(null)}
          />
        </label>
        <label>
          <span className="field-label">Direction</span>
          <select
            value={value ? String((Math.round(value.bearingDeg / 45) * 45) % 360) : ''}
            onChange={(e) => props.onChange(e.target.value === '' ? null : { bearingDeg: Number(e.target.value), yards: value?.yards ?? 100 })}
          >
            <option value="">{props.none}</option>
            {HEADINGS.map((h) => (
              <option key={h.point} value={h.deg}>
                {h.point}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
    </div>
  );
}

// A spot hunted from that isn't a stand, with a way to make it one.
function NewSpot(props: { report: HuntReport; spotTypes: { id: MarkerType; label: string }[]; onName(name: string | null): void; onMakeStand(type: MarkerType): void }) {
  const spot = props.report.spot!;
  const [type, setType] = useState<MarkerType>(props.spotTypes[0]?.id ?? 'stand');
  return (
    <Field label="New spot">
      <input type="text" placeholder="Name it, e.g. big oak on the bench" value={spot.name ?? ''} onChange={(e) => props.onName(e.target.value || null)} />
      <p className="hint">
        Marked by GPS{spot.accuracyM !== null ? ` (±${spot.accuracyM} m)` : ''} on the phone. It's not a hunting location; make it one if you'll keep hunting there.
      </p>
      <div className="spot-actions">
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {props.spotTypes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <button onClick={() => props.onMakeStand(type)}>Add to Hunting Locations</button>
      </div>
    </Field>
  );
}
