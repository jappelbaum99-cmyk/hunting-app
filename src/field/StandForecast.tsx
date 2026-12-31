import { useState, type CSSProperties } from 'react';

import { Icon } from '@/components/Icon';
import type { FieldRated, StandPicks } from '@/field/useStandPicks';
import { compassPointOf, RATING_LABELS, type StandRating } from '@/lib/standRating';
import { PHASE_LABELS, THERMAL_RATING_LABELS } from '@/lib/thermals';

export const RATING_COLORS: Record<StandRating, string> = { good: '#34c759', ok: '#ffcc00', bad: '#ff453a', unset: '#8e8e93' };
const GROUPS: StandRating[] = ['good', 'ok', 'bad', 'unset'];
const WIND_WORDS: Record<StandRating, string> = { good: 'good', ok: 'close', bad: 'bad', unset: 'not set' };
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const landMissing = (r: FieldRated) => !!r.thermal?.reason.startsWith('Thermals: terrain');

function agoText(at: number): string {
  const min = Math.round((Date.now() - at) / 60_000);
  return min < 2 ? 'just now' : min < 90 ? `${min} min ago` : min < 36 * 60 ? `${Math.round(min / 60)} hours ago` : `${Math.round(min / 1440)} days ago`;
}

// Why there's nothing to show yet, or null when there is.
export function picksMissing(picks: StandPicks): string | null {
  if (!picks.place) return 'No stands on this phone yet. Join your camp on the Camp tab and they show up here.';
  if (picks.forecast) return null;
  if (picks.expired) return 'The saved forecast has run out. Open this once with signal to get a new one.';
  return picks.offline ? 'No forecast saved yet. Open this once with signal.' : 'Getting the forecast…';
}

// How old the forecast is, said plainly once it matters.
function ForecastAge({ picks }: { picks: StandPicks }) {
  const at = picks.forecast?.fetchedAt;
  if (!at) return null;
  const old = Date.now() - at > 6 * 3600_000;
  return (
    <p className={old ? 'field-warn' : 'muted weather-age'}>
      {picks.offline ? 'No signal · ' : ''}Forecast from {agoText(at)}
      {old ? ', so the wind may have changed. Check it at the stand.' : ' (Open-Meteo)'}
    </p>
  );
}

// Which hunt, and the time in it: shared by the Stands tab and the map.
export function HuntTimePicker({ picks }: { picks: StandPicks }) {
  const { sit, time, hour, thermal } = picks;
  if (!sit || !hour) return null;
  return (
    <div className="sf-time">
      <div className="sf-time-row">
        <select value={sit.id} onChange={(e) => picks.onSit(e.target.value)} aria-label="Which hunt">
          {picks.sits.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id === 'now' ? 'Now, next 4 hours' : s.label}
            </option>
          ))}
        </select>
        <strong>{clock(time)}</strong>
      </div>
      <input
        type="range"
        min={0}
        max={Math.round((sit.end - sit.start) / 300_000)}
        value={Math.round((time - sit.start) / 300_000)}
        onChange={(e) => picks.onTime(sit.start + Number(e.target.value) * 300_000)}
        aria-label="Time in the hunt"
        aria-valuetext={clock(time)}
      />
      <p className="sf-air">
        <span className="sf-arrow" style={{ transform: `rotate(${hour.windFromDeg + 180}deg)` }} aria-hidden>
          <Icon name="arrow" size={14} />
        </span>
        {compassPointOf(hour.windFromDeg)} wind {Math.round(hour.windMph)} mph
        {thermal && (
          <span className="muted">
            {' '}
            · thermals {PHASE_LABELS[thermal.phase].toLowerCase()}, {thermal.strength}
          </span>
        )}
      </p>
    </div>
  );
}

function RatingChip({ rating }: { rating: StandRating }) {
  return (
    <span className="sf-chip" style={{ '--rating': RATING_COLORS[rating] } as CSSProperties}>
      {RATING_LABELS[rating]}
    </span>
  );
}

// What the wind and the thermals each say at the picked time.
function Verdicts({ r }: { r: FieldRated }) {
  return (
    <span className="sf-verdicts">
      <span className={`sf-verdict v-${r.windRating}`}>Wind {WIND_WORDS[r.windRating]}</span>
      {r.thermal && !landMissing(r) && <span className={`sf-verdict v-${r.thermal.rating}`}>Thermals {THERMAL_RATING_LABELS[r.thermal.rating].toLowerCase()}</span>}
    </span>
  );
}

const unsetHint = 'Set its good winds on the hub to rate it.';

// One stand on the map card, or under the hunt picker. What the thermals do
// folds away there, so the card stays small.
export function StandVerdict({ r, when }: { r: FieldRated; when: string }) {
  return (
    <div className="sf-one">
      <div className="sf-one-head">
        <RatingChip rating={r.rating} /> <span className="muted">{when}</span>
      </div>
      <p>{r.rating === 'unset' ? unsetHint : (r.sit?.summary ?? r.reason)}</p>
      {r.thermal && !landMissing(r) && (
        <details>
          <summary>
            Thermals {THERMAL_RATING_LABELS[r.thermal.rating].toLowerCase()}
          </summary>
          <p className="muted">{r.thermal.reason}</p>
        </details>
      )}
    </div>
  );
}

// Hunt tab › Hunt forecast: when to hunt, with every stand's rating, best first, folded away under it.
export function StandForecastCard({ picks, onMap }: { picks: StandPicks; onMap(): void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const missing = picksMissing(picks);
  const { sit } = picks;
  return (
    <section className="field-card stand-forecast">
      <h2>Hunt forecast</h2>
      {picks.places.length > 1 && (
        <select value={picks.place?.id} onChange={(e) => picks.onPlace(e.target.value)} aria-label="Which property">
          {picks.places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      {missing && <p className="field-hint">{missing}</p>}
      {!missing && sit && (
        <>
          <HuntTimePicker picks={picks} />
          <button className="end-button" onClick={onMap}>
            See the wind and thermals on the map
          </button>
          <details className="sf-stands">
            <summary>
              <span>Good and bad stands</span>
              <span className="sf-counts">
                {GROUPS.filter((g) => picks.rated.some((r) => r.rating === g)).map((g) => (
                  <span key={g} style={{ '--rating': RATING_COLORS[g] } as CSSProperties}>
                    {picks.rated.filter((r) => r.rating === g).length} {RATING_LABELS[g].toLowerCase()}
                  </span>
                ))}
              </span>
            </summary>
          {GROUPS.map((group) => {
            const items = picks.rated.filter((r) => r.rating === group);
            if (!items.length) return null;
            return (
              <div key={group} className="sf-group" style={{ '--rating': RATING_COLORS[group] } as CSSProperties}>
                <h3>
                  {RATING_LABELS[group]} <span className="muted">{items.length}</span>
                </h3>
                <ul>
                  {items.map((r) => {
                    const open = openId === r.stand.id;
                    return (
                      <li key={r.stand.id}>
                        <button className="sf-row" aria-expanded={open} onClick={() => setOpenId(open ? null : r.stand.id)}>
                          <span className="sf-name">{r.stand.name}</span>
                          {r.sit && group !== 'unset' && (
                            <span className="sf-strip" aria-hidden>
                              {r.sit.stretches.map((s) => (
                                <i key={s.start} style={{ flexGrow: s.end - s.start, background: RATING_COLORS[s.rating] }} />
                              ))}
                              <b style={{ left: `${((picks.time - sit.start) / (sit.end - sit.start)) * 100}%` }} />
                            </span>
                          )}
                          <span className="sf-why">{group === 'unset' ? unsetHint : (r.sit?.summary ?? r.reason)}</span>
                          {open && (
                            <>
                              <span className="sf-at muted">At {clock(picks.time)}</span>
                              <Verdicts r={r} />
                              <span className="sf-why">{r.reason}</span>
                              {r.thermal && !r.reason.startsWith('Thermals') && <span className="sf-why">{r.thermal.reason}</span>}
                            </>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          {!picks.land && <p className="field-hint">Still getting the lay of the land, so some stands go by the wind alone for now.</p>}
          {!picks.beddingKnown && <p className="field-warn">Bedding areas aren&apos;t marked on this phone yet, so scent into them isn&apos;t counted. Update the hub and leave it open a minute.</p>}
          <p className="field-hint">Tap a stand for why. The bar is the whole hunt, start to end; the line is the time picked above. A guide only: check the wind at the stand.</p>
          </details>
          <ForecastAge picks={picks} />
        </>
      )}
    </section>
  );
}

// The bar over the map while the wind is showing.
export function WindBar({ picks, onClose }: { picks: StandPicks; onClose(): void }) {
  const missing = picksMissing(picks);
  return (
    <div className="fm-wind">
      <button className="fm-close" onClick={onClose} aria-label="Hide the wind">
        <Icon name="close" size={18} />
      </button>
      {missing ? <p>{missing}</p> : <HuntTimePicker picks={picks} />}
      {!missing && !picks.beddingKnown && <p className="muted">Bedding isn&apos;t counted until the hub is updated.</p>}
      {!missing && (picks.offline || Date.now() - picks.forecast!.fetchedAt > 6 * 3600_000) && <ForecastAge picks={picks} />}
    </div>
  );
}
