import { useState } from 'react';

import { Icon } from '@/components/Icon';
import { appleMapsUrl, type FieldData, type FieldStand } from '@/field/fieldData';
import { phoneStandCards, StandNotes, todoLabel } from '@/field/StandNotes';
import { bearingDeg } from '@/field/distance';
import { otherAnimals, standStats, type StandStats } from '@/lib/huntStats';
import { DEER_KINDS, sightingLabel } from '@/lib/reports';
import { roundAcres, standDensity } from '@/lib/standDensity';
import { compassPointOf } from '@/lib/standRating';
import { standsByDistance } from '@/lib/standSuggest';
import { formatDistance } from '@/lib/trails';
import type { FieldNote, HuntReport } from '@/types/models';

interface Fix {
  lat: number;
  lng: number;
  accuracyM: number;
  at: number;
}

// How the map opens for a stand: just there, with its wind showing, or ready to move it.
export type StandOnMap = 'show' | 'wind' | 'move';

// The Stands tab: how many there are and how thick, the closest one, and each
// stand with what can be done there (directions, wind, moving it, its notes).
export function StandsTab(props: {
  data: FieldData;
  reports: HuntReport[];
  fix: Fix | null;
  gpsError: string | null;
  onMap(stand: FieldStand, how: StandOnMap): void;
  // Sends the spot you're standing at as the stand's new location.
  onMoveHere(stand: FieldStand): void;
  onNote(note: FieldNote): void;
  onMessage(m: string): void;
}) {
  const { data, reports } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const fresh = props.fix && Date.now() - props.fix.at < 60_000 ? props.fix : null;
  if (data.stands.length === 0) {
    return (
      <section className="field-card">
        <h2>Your stands</h2>
        <p className="field-hint">
          {data.camp ? 'No stands yet. They show up here once the hub turns on camp sync.' : 'No stands yet. Join your camp on the Camp tab and they show up here.'}
        </p>
      </section>
    );
  }

  const byDistance = fresh ? standsByDistance(data.stands, fresh) : [];
  const away = new Map(byDistance.map((s) => [s.stand.id, s.meters]));
  const closest = byDistance[0];
  const open = (id: string) => {
    setOpenId(id);
    requestAnimationFrame(() => document.getElementById(`stand-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  return (
    <>
      <StandCount data={data} />
      <section className="field-card closest-stand">
        <h2>Closest to you</h2>
        {closest && fresh ? (
          <button className="closest-row" onClick={() => open(closest.stand.id)}>
            <Icon name="stand" size={24} />
            <span>
              <strong>{closest.stand.name}</strong>
              <span className="muted">
                {formatDistance(closest.meters)} {compassPointOf(bearingDeg(fresh, closest.stand))} of you · GPS ±{Math.round(fresh.accuracyM)} m
              </span>
            </span>
            <Icon name="chevron-right" size={20} />
          </button>
        ) : (
          <p className="field-hint">{props.gpsError ?? 'Finding your location…'}</p>
        )}
      </section>

      <section className="field-card">
        <h2>Your stands</h2>
        <ul className="field-list stands">
          {data.stands.map((s) => (
            <StandRow key={s.id} {...props} stand={s} fresh={fresh} meters={away.get(s.id) ?? null} reports={reports.filter((r) => r.standId === s.id)} open={openId === s.id} onOpen={(on) => setOpenId(on ? s.id : null)} />
          ))}
        </ul>
      </section>
    </>
  );
}

// How many stands, and how many acres each one has to itself.
function StandCount({ data }: { data: FieldData }) {
  const rows = standDensity(data.stands, data.map?.properties ?? []);
  const inside = rows.reduce((n, r) => n + r.stands, 0);
  const acres = rows.reduce((n, r) => n + r.acres, 0);
  return (
    <section className="field-card stand-count">
      <div className="stat-tiles">
        <div>
          <strong>{data.stands.length}</strong>
          <span>stand{data.stands.length === 1 ? '' : 's'}</span>
        </div>
        <div>
          <strong>{inside ? roundAcres(acres) : '–'}</strong>
          <span>acres</span>
        </div>
        <div>
          <strong>{inside ? roundAcres(acres / inside) : '–'}</strong>
          <span>acres per stand</span>
        </div>
      </div>
      {rows.length > 1 && (
        <ul className="density-rows">
          {rows.map((r) => (
            <li key={r.id}>
              <span>{r.name}</span>
              <span className="muted">
                {r.stands} stand{r.stands === 1 ? '' : 's'} on {roundAcres(r.acres)} ac · {roundAcres(r.acresPerStand)} ac each
              </span>
            </li>
          ))}
        </ul>
      )}
      {inside === 0 && <p className="field-hint">Acres show once the hub shares the map with this phone.</p>}
      {inside > 0 && inside < data.stands.length && <p className="field-hint">{data.stands.length - inside} outside any property line, so not counted in the acres.</p>}
    </section>
  );
}

function StandRow(props: {
  data: FieldData;
  stand: FieldStand;
  fresh: Fix | null;
  meters: number | null;
  reports: HuntReport[];
  open: boolean;
  onOpen(on: boolean): void;
  onMap(stand: FieldStand, how: StandOnMap): void;
  onMoveHere(stand: FieldStand): void;
  onNote(note: FieldNote): void;
  onMessage(m: string): void;
}) {
  const { data, stand, open } = props;
  const [moving, setMoving] = useState(false);
  const stats = standStats(props.reports);
  const { todo } = phoneStandCards(data, stand.id);
  // A new spot sent that the hub hasn't moved it to or turned down yet.
  const pendingMove = data.pins.some((p) => p.moveStandId === stand.id && !p.deletedAt && !data.handled[p.id]);
  return (
    <li id={`stand-${stand.id}`}>
      <div className="stand-top">
        <button className="stand-head" onClick={() => props.onOpen(!open)} aria-expanded={open}>
          <span>
            {todo > 0 && (
              <span className="stand-flag" role="img" aria-label={todoLabel(todo)}>
                <Icon name="flag" size={16} />
              </span>
            )}
            <strong>{stand.name}</strong>
            {stand.place && <span className="stand-place"> · {stand.place}</span>}
          </span>
          <span className="muted">
            {[
              props.meters !== null ? formatDistance(props.meters) : null,
              stand.goodWinds.length > 0 ? `good on ${stand.goodWinds.join(' ')}` : null,
              stats.hunts ? `${stats.hunts} hunt${stats.hunts === 1 ? '' : 's'}, ${stats.deer} deer` : null,
              todo > 0 ? todoLabel(todo) : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'No hunts yet'}
          </span>
        </button>
        <span className={`stand-caret${open ? ' open' : ''}`} aria-hidden>
          <Icon name="chevron-right" size={18} />
        </span>
      </div>
      {pendingMove && <p className="field-hint move-pending">New spot saved. The hub moves the stand once someone there says OK.</p>}
      {open && (
        <div className="stand-body">
          <div className="stand-actions">
            <a href={appleMapsUrl(stand)}>
              <Icon name="pin" size={18} /> Directions
            </a>
            <button onClick={() => props.onMap(stand, 'wind')}>
              <Icon name="steady" size={18} /> Wind and thermals
            </button>
            <button onClick={() => props.onMap(stand, 'show')}>
              <Icon name="map" size={18} /> See on map
            </button>
            <button aria-expanded={moving} className={moving ? 'active' : ''} onClick={() => setMoving(!moving)}>
              <Icon name="locate" size={18} /> Move stand
            </button>
          </div>
          {moving && (
            <div className="stand-move">
              <button className="move-button" disabled={!props.fresh} onClick={() => props.onMoveHere(stand)}>
                {props.fresh ? `Use my spot (GPS ±${Math.round(props.fresh.accuracyM)} m)` : 'Use my spot (finding GPS…)'}
              </button>
              <button className="move-button" onClick={() => props.onMap(stand, 'move')}>
                Pick the spot on the map
              </button>
            </div>
          )}
          <StandNotes data={data} stand={stand} onNote={props.onNote} onMessage={props.onMessage} />
          {stats.hunts > 0 && <FieldStandHistory stats={stats} reports={props.reports} />}
        </div>
      )}
    </li>
  );
}

function FieldStandHistory({ stats, reports }: { stats: StandStats; reports: HuntReport[] }) {
  const most = Math.max(1, ...stats.headings.map((h) => h.count));
  const other = otherAnimals(reports);
  return (
    <div className="stand-history">
      <div className="stat-tiles">
        <div>
          <strong>{stats.hunts}</strong>
          <span>hunts</span>
        </div>
        <div>
          <strong>{stats.deer}</strong>
          <span>deer</span>
        </div>
        <div>
          <strong>{stats.hunts ? (stats.deer / stats.hunts).toFixed(1) : '–'}</strong>
          <span>per hunt</span>
        </div>
      </div>
      {stats.byKind.length > 0 && (
        <p className="kind-totals">
          {stats.byKind
            .filter((k) => DEER_KINDS[k.kind].deer)
            .map((k) => sightingLabel({ kind: k.kind, count: k.count, notes: null }))
            .join(' · ')}
          {other && ` · ${other}`}
        </p>
      )}
      {stats.headings.some((h) => h.count > 0) && (
        <>
          <h4>Which way deer travel</h4>
          <ul className="heading-bars">
            {stats.headings.map((h) => (
              <li key={h.point}>
                <span className="heading-label">
                  <span style={{ display: 'inline-grid', transform: `rotate(${h.deg}deg)` }}>
                    <Icon name="arrow" size={12} />
                  </span>{' '}
                  {h.point}
                </span>
                <span className="heading-track">{h.count > 0 && <span className="heading-bar" style={{ width: `${(h.count / most) * 100}%` }} />}</span>
                <span className="heading-count">{h.count || ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(stats.morning.hunts > 0 || stats.evening.hunts > 0) && (
        <p className="field-hint">
          {stats.morning.hunts > 0 && `Mornings: ${(stats.morning.deer / stats.morning.hunts).toFixed(1)} deer a hunt. `}
          {stats.evening.hunts > 0 && `Evenings: ${(stats.evening.deer / stats.evening.hunts).toFixed(1)} deer a hunt.`}
        </p>
      )}
    </div>
  );
}
