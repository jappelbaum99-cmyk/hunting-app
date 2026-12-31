import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { activityOf, buckSummary, MIN_PERIOD_VISITS, RUT_PERIODS, rutTiming, TIME_BANDS, visitsFrom, type Visit } from '@/lib/photoActivity';
import type { CameraPhoto, PhotoPlace } from '@/types/models';

// Trail Cameras › Activity: deer from the tagged photos in view (the Photo
// Locations pick and the filters), counted as visits: where, which weeks, what
// time of day, and each named buck.
export function PhotoActivityView(props: {
  photos: CameraPhoto[];
  placeOf(photo: CameraPhoto): PhotoPlace;
  spotOf(cameraId: string): [number, number] | null;
  placeLabel(place: PhotoPlace): string;
  // Shows that buck's photos.
  onPickBuck(name: string): void;
}) {
  const { photos, placeOf, spotOf } = props;
  const activity = useMemo(() => activityOf(visitsFrom(photos, placeOf, spotOf)), [photos, placeOf, spotOf]);
  const untagged = photos.filter((p) => p.status === 'new').length;

  if (activity.deerVisits === 0) {
    return (
      <div className="activity">
        <p className="camera-empty">
          No tagged deer in these photos yet. Tag photos (the quick tags or Custom…) and they're counted here.
          {untagged > 0 && ` ${untagged} photo${untagged === 1 ? ' is' : 's are'} still to review.`}
        </p>
      </div>
    );
  }

  const hourMax = Math.max(1, ...activity.hours.map((h) => h.visits));
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);

  return (
    <div className="activity">
      <p className="hint">
        Counted as visits: photos from one camera less than 30 minutes apart are one visit, and each visit counts the most deer in any one photo. Uses the Photo
        Locations pick and the filters on the left.{untagged > 0 && ` ${untagged} photo${untagged === 1 ? ' is' : 's are'} still to review and not counted.`}
      </p>

      <div className="activity-tiles">
        <Tile value={activity.deerVisits} label="Deer visits" />
        <Tile value={activity.buckVisits} label="With a buck" />
        <Tile
          value={activity.buckVisits ? pct(activity.daylightBuckVisits / activity.buckVisits) : '–'}
          label="Buck visits in daylight"
          title="Daylight and dawn or dusk, by where the sun was at the camera"
        />
        <Tile value={`${activity.counts.buck} / ${activity.counts.doe} / ${activity.counts.fawn}`} label="Bucks / does / fawns seen" />
      </div>

      <section className="activity-card">
        <h3>Deer visits by week</h3>
        <WeekBars
          label="Deer visits by week"
          weeks={activity.weeks.map((w) => ({ start: w.start, count: w.visits, title: `Week of ${day(w.start)}: ${w.visits} deer visit${w.visits === 1 ? '' : 's'}, ${w.buckVisits} with a buck` }))}
        />
      </section>

      <section className="activity-card">
        <h3>Deer visits by time of day</h3>
        <div className="activity-bars hours" role="img" aria-label="Deer visits by hour of the day">
          {activity.hours.map((h, i) => (
            <span key={i} className="activity-bar-slot" title={`${hourLabel(i)}–${hourLabel((i + 1) % 24)}: ${h.visits} deer visit${h.visits === 1 ? '' : 's'}, ${h.buckVisits} with a buck`}>
              <span className="activity-bar" style={{ height: `${(h.visits / hourMax) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="activity-axis hours">
          {[0, 6, 12, 18].map((h) => (
            <span key={h}>{hourLabel(h)}</span>
          ))}
          <span>12a</span>
        </div>
      </section>

      <section className="activity-card">
        <h3>By location</h3>
        <table className="activity-table">
          <thead>
            <tr>
              <th>Location</th>
              <th>Deer visits</th>
              <th>With a buck</th>
              <th title="Share of its deer visits in daylight, dawn or dusk">Daylight</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {activity.places.map((p) => (
              <tr key={p.key}>
                <td>{props.placeLabel(p.place)}</td>
                <td>{p.visits}</td>
                <td>{p.buckVisits}</td>
                <td>{p.daylight === null ? '–' : pct(p.daylight)}</td>
                <td>{day(p.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {activity.bucks.length > 0 && (
        <section className="activity-card">
          <h3>Named bucks</h3>
          <table className="activity-table">
            <thead>
              <tr>
                <th>Buck</th>
                <th>Visits</th>
                <th>In daylight</th>
                <th>First seen</th>
                <th>Last seen</th>
                <th>Mostly at</th>
              </tr>
            </thead>
            <tbody>
              {activity.bucks.map((b) => (
                <tr key={b.name}>
                  <td>
                    <button className="link-button" onClick={() => props.onPickBuck(b.name)} title="Show this buck's photos">
                      {b.name}
                    </button>
                  </td>
                  <td>{b.visits}</td>
                  <td>{b.daylight}</td>
                  <td>{day(b.first)}</td>
                  <td>{day(b.last)}</td>
                  <td>{props.placeLabel(b.places[0])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Tile({ value, label, title }: { value: number | string; label: string; title?: string }) {
  return (
    <div className="activity-tile" title={title}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

// Above the photos when a place or camera is picked in Photo Locations: its
// numbers at a glance, deer visits by week and by time of day, and its top
// buck. Uses the same counting as Activity (visits, not photos).
export function LocationStats(props: {
  title: string;
  photos: CameraPhoto[];
  placeOf(photo: CameraPhoto): PhotoPlace;
  spotOf(cameraId: string): [number, number] | null;
  onOpenActivity(): void;
  onPickBuck(name: string): void;
  onHide(): void;
}) {
  const { photos, placeOf, spotOf } = props;
  const activity = useMemo(() => activityOf(visitsFrom(photos, placeOf, spotOf)), [photos, placeOf, spotOf]);
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const lastDeer = activity.places.reduce((t, p) => Math.max(t, p.last), 0);
  // The last 16 weeks that had photos, so the bars stay readable.
  // At least 8 weeks wide (empty weeks before the first), so a few weeks of
  // photos don't make giant bars.
  const weeks = activity.weeks.slice(-16);
  while (weeks.length && weeks.length < 8) {
    const d = new Date(weeks[0].start);
    d.setDate(d.getDate() - 7);
    weeks.unshift({ start: d.getTime(), visits: 0, buckVisits: 0 });
  }
  const weekMax = Math.max(1, ...weeks.map((w) => w.visits));
  const hourMax = Math.max(1, ...activity.hours.map((h) => h.visits));
  const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
  const toReview = photos.filter((p) => p.status === 'new').length;

  return (
    <section className="location-stats">
      <div className="location-stats-head">
        <h3 title={props.title}>{props.title}</h3>
        <span className="location-stats-links">
          <button className="link-button" onClick={props.onOpenActivity}>
            All activity
          </button>
          <button className="link-button" onClick={props.onHide} title="Hide these numbers (show them again from Photo Locations)">
            Hide
          </button>
        </span>
      </div>
      <div className="location-stats-numbers">
        <Stat value={photos.length} label="photos" />
        <Stat value={activity.deerVisits} label="deer visits" />
        <Stat value={activity.buckVisits} label="with a buck" />
        <Stat
          value={activity.buckVisits ? `${Math.round((activity.daylightBuckVisits / activity.buckVisits) * 100)}%` : '–'}
          label="bucks in daylight"
          title="Share of buck visits in daylight, dawn or dusk"
        />
        <Stat value={lastDeer ? day(lastDeer) : '–'} label="last deer" />
        {toReview > 0 && <Stat value={toReview} label="to review" />}
      </div>
      {activity.deerVisits > 0 ? (
        <div className="location-stats-charts">
          <div className="mini-chart">
            <span className="mini-chart-title">Deer visits by week</span>
            <div className="activity-bars mini" role="img" aria-label="Deer visits by week">
              {weeks.map((w) => (
                <span key={w.start} className="activity-bar-slot" title={`Week of ${day(w.start)}: ${w.visits} deer visit${w.visits === 1 ? '' : 's'}, ${w.buckVisits} with a buck`}>
                  <span className="activity-bar" style={{ height: `${(w.visits / weekMax) * 100}%` }} />
                </span>
              ))}
            </div>
            <div className="activity-axis">
              <span>{day(weeks[0].start)}</span>
              <span>{day(weeks[weeks.length - 1].start)}</span>
            </div>
          </div>
          <div className="mini-chart">
            <span className="mini-chart-title">By time of day</span>
            <div className="activity-bars mini" role="img" aria-label="Deer visits by hour of the day">
              {activity.hours.map((h, i) => (
                <span key={i} className="activity-bar-slot" title={`${hourLabel(i)}–${hourLabel((i + 1) % 24)}: ${h.visits} deer visit${h.visits === 1 ? '' : 's'}, ${h.buckVisits} with a buck`}>
                  <span className="activity-bar" style={{ height: `${(h.visits / hourMax) * 100}%` }} />
                </span>
              ))}
            </div>
            <div className="activity-axis">
              <span>12a</span>
              <span>6a</span>
              <span>12p</span>
              <span>6p</span>
              <span>12a</span>
            </div>
          </div>
          <div className="mini-chart location-bucks">
            <span className="mini-chart-title">Named bucks here</span>
            {activity.bucks.length === 0 ? (
              <span className="muted">None tagged yet</span>
            ) : (
              <ul>
                {activity.bucks.slice(0, 4).map((b) => (
                  <li key={b.name}>
                    <button className="link-button" onClick={() => props.onPickBuck(b.name)} title="Show this buck's photos">
                      {b.name}
                    </button>
                    <span className="muted">
                      {' '}
                      {b.visits} visit{b.visits === 1 ? '' : 's'} · last {day(b.last)}
                    </span>
                  </li>
                ))}
                {activity.bucks.length > 4 && <li className="muted">+{activity.bucks.length - 4} more</li>}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <p className="hint location-stats-empty">No tagged deer here yet. Tag photos and the charts fill in.</p>
      )}
    </section>
  );
}

function Stat({ value, label, title }: { value: number | string; label: string; title?: string }) {
  return (
    <span className="location-stat" title={title}>
      <strong>{value}</strong> {label}
    </span>
  );
}

// A bar for each week with its count on top and its date underneath. Many
// weeks scroll sideways, starting at the newest, so every one keeps its label.
function WeekBars({ weeks, label, peak }: { weeks: { start: number; count: number; title: string }[]; label: string; peak?: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [weeks.length]);
  const max = Math.max(1, ...weeks.map((w) => w.count));
  return (
    <div ref={box} className="week-bars" role="group" aria-label={label} tabIndex={0}>
      {weeks.map((w, i) => {
        const d = new Date(w.start);
        const newYear = i === 0 || new Date(weeks[i - 1].start).getFullYear() !== d.getFullYear();
        return (
          <div key={w.start} className="week-slot" title={w.title}>
            <div className="week-plot">
              <span className="week-count">{w.count || ''}</span>
              <span className={`activity-bar${w.start === peak ? ' peak' : ''}`} style={{ height: `${(w.count / max) * 100}px` }} />
            </div>
            <span className="week-date">{d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            <span className="week-year">{newYear ? d.getFullYear() : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

const hourName = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Trail Cameras › Bucks: bucks in general (how many, when, where, daylight,
// rut timing) and each named buck's pattern, from the tagged photos in view.
export function BucksView(props: {
  photos: CameraPhoto[];
  placeOf(photo: CameraPhoto): PhotoPlace;
  spotOf(cameraId: string): [number, number] | null;
  placeLabel(place: PhotoPlace): string;
  photoUrl(photo: CameraPhoto): string;
  onPickBuck(name: string): void;
}) {
  const { photos, placeOf, spotOf } = props;
  const s = useMemo(() => buckSummary(photos, placeOf, spotOf), [photos, placeOf, spotOf]);
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  if (s.buckVisits === 0) {
    return (
      <div className="activity">
        <p className="camera-empty">No bucks tagged in these photos yet. Tag bucks (B, or Custom… with a named buck) and they show here.</p>
      </div>
    );
  }
  const hourMax = Math.max(1, ...s.hours);
  const ratio = s.bucksSeen && s.doesSeen ? `1 : ${(s.doesSeen / s.bucksSeen).toFixed(1)}` : '–';
  return (
    <div className="activity bucks-view">
      <p className="hint">
        Counted as visits, not photos. The same buck again within an hour is one visit: a named buck at any camera, an unnamed one at the same camera. Name your bucks and they
        count best. From the Photo Locations pick and the filters on the left.
      </p>
      <div className="activity-tiles">
        <Tile value={s.buckVisits} label="Buck visits" />
        <Tile value={s.inLight} label="In shooting light" title="Buck visits with a photo between half an hour before sunrise and half an hour after sunset" />
        <Tile value={s.profiles.length} label="Named bucks" />
        <Tile value={s.daylightShare == null ? '–' : pct(s.daylightShare)} label="Buck visits in daylight" title="Daylight and dawn or dusk, by where the sun was at the camera" />
        <Tile value={ratio} label="Bucks to does seen" title="Bucks and does counted over all visits; cameras see does more, so read it as a trend, not a census" />
      </div>

      <section className="activity-card">
        <h3>Buck visits by week{s.peakWeek ? <span className="muted"> · most in the week of {day(s.peakWeek)}</span> : null}</h3>
        <WeekBars
          label="Buck visits by week"
          peak={s.peakWeek}
          weeks={s.weeks.map((w) => ({ start: w.start, count: w.visits, title: `Week of ${day(w.start)}: ${w.visits} buck visit${w.visits === 1 ? '' : 's'}, ${w.inLight} in shooting light` }))}
        />
      </section>

      <section className="activity-card">
        <h3>
          Bucks in shooting light by week{s.peakLightWeek ? <span className="muted"> · most in the week of {day(s.peakLightWeek)}</span> : null}
        </h3>
        {s.inLight > 0 ? (
          <WeekBars
            label="Buck visits in shooting light by week"
            peak={s.peakLightWeek}
            weeks={s.weeks.map((w) => ({ start: w.start, count: w.inLight, title: `Week of ${day(w.start)}: ${w.inLight} of ${w.visits} buck visit${w.visits === 1 ? '' : 's'} in shooting light` }))}
          />
        ) : (
          <p className="hint">No buck visits in shooting light in these photos.</p>
        )}
        <p className="hint">Half an hour before sunrise to half an hour after sunset at the camera, that day.</p>
      </section>

      <section className="activity-card">
        <h3>Buck visits by time of day</h3>
        <div className="activity-bars hours" role="img" aria-label="Buck visits by hour">
          {s.hours.map((n, i) => (
            <span key={i} className="activity-bar-slot" title={`${hourName(i)}: ${n} buck visit${n === 1 ? '' : 's'}`}>
              <span className="activity-bar" style={{ height: `${(n / hourMax) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="activity-axis">
          <span>12a</span>
          <span>6a</span>
          <span>12p</span>
          <span>6p</span>
          <span>12a</span>
        </div>
      </section>

      <RutTimingCard visits={s.visits} seasons={s.rutSeasons} />

      {s.profiles.length > 0 && (
        <section className="activity-card">
          <h3>Named bucks</h3>
          <div className="buck-cards">
            {s.profiles.map((b) => {
              const photo = b.photoId ? photos.find((p) => p.id === b.photoId) : undefined;
              const monthMax = Math.max(1, ...b.months);
              return (
                <article key={b.name} className="buck-card">
                  {photo ? <img src={props.photoUrl(photo)} alt={`${b.name}, latest photo`} loading="lazy" /> : <div className="buck-noimg">No photo kept</div>}
                  <div className="buck-body">
                    <strong className="buck-name">{b.name}</strong>
                    <span className="muted">
                      {b.visits} visit{b.visits === 1 ? '' : 's'} · {b.daylight} in daylight · seen {b.seasons.map((y) => `${y}`).join(', ')}
                    </span>
                    <span>
                      First {day(b.first)}, last {day(b.last)}
                    </span>
                    {b.peakHours && (
                      <span>
                        Most likely: <strong>{props.placeLabel(b.places[0].place)}</strong>, {hourName(b.peakHours[0])}–{hourName(b.peakHours[1])}
                      </span>
                    )}
                    <div className="buck-months" role="img" aria-label={`${b.name} by month`}>
                      {b.months.map((n, i) => (
                        <span key={i} className="activity-bar-slot" title={`${MONTH_SHORT[i]}: ${n}`}>
                          <span className="activity-bar" style={{ height: `${(n / monthMax) * 100}%` }} />
                        </span>
                      ))}
                    </div>
                    <div className="activity-axis">
                      <span>Jan</span>
                      <span>Jun</span>
                      <span>Dec</span>
                    </div>
                    {b.places.length > 1 && (
                      <span className="muted">Also at {b.places.slice(1, 4).map((p) => `${props.placeLabel(p.place)} (${p.visits})`).join(', ')}</span>
                    )}
                    <button className="link-button" onClick={() => props.onPickBuck(b.name)}>
                      See his photos
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="activity-card">
        <h3>Where bucks show up</h3>
        <table className="activity-table">
          <thead>
            <tr>
              <th>Location</th>
              <th>Buck visits</th>
              <th>Daylight</th>
              <th>Named bucks</th>
            </tr>
          </thead>
          <tbody>
            {s.places.map((p) => (
              <tr key={props.placeLabel(p.place)}>
                <td>{props.placeLabel(p.place)}</td>
                <td>{p.visits}</td>
                <td>{p.daylight == null ? '–' : pct(p.daylight)}</td>
                <td>{p.named.join(', ') || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const seasonName = (y: number) => `${y}–${String(y + 1).slice(2)}`;

// When bucks moved from September to January: each half month's share of buck
// visits in daylight, and a grid of visits by time of day, so a jump in
// daylight movement (late October, say) stands out. All seasons pool by date.
function RutTimingCard({ visits, seasons }: { visits: Visit[]; seasons: number[] }) {
  const [season, setSeason] = useState<number | null>(null);
  const t = useMemo(() => rutTiming(visits, season), [visits, season]);
  if (seasons.length === 0) return null;
  const total = t.periods.reduce((n, p) => n + p.visits, 0);
  const max = Math.max(1, ...t.grid.flat());
  const share = (i: number) => (t.periods[i].known ? t.periods[i].daylight / t.periods[i].known : null);
  const best = t.bestDaylight;
  return (
    <section className="activity-card rut-timing">
      <div className="rut-timing-head">
        <h3>When bucks move, September to January</h3>
        {seasons.length > 1 && (
          <select value={season ?? ''} onChange={(e) => setSeason(e.target.value ? Number(e.target.value) : null)} aria-label="Season">
            <option value="">All seasons</option>
            {seasons.map((y) => (
              <option key={y} value={y}>
                {seasonName(y)} season
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="rut-timing-answer">
        {total === 0
          ? 'No buck visits from September to January in this season.'
          : best !== null
            ? <>
                Most daylight movement: <strong>{RUT_PERIODS[best]}</strong>, {Math.round((share(best) ?? 0) * 100)}% of {t.periods[best].known} buck visits in daylight.
              </>
            : `Not enough buck visits yet to compare (a half month needs ${MIN_PERIOD_VISITS}).`}
      </p>
      <div className="rut-grid-wrap">
        <table className="rut-grid">
          <thead>
            <tr>
              <th />
              {RUT_PERIODS.map((label, i) => (
                <th key={label} className={i === best ? 'best' : ''}>
                  {label.replace(' ', '\n')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="rut-daylight">
              <th title="Share of buck visits in daylight, dawn or dusk, by where the sun was at the camera">Daylight</th>
              {t.periods.map((p, i) => {
                const v = share(i);
                return (
                  <td
                    key={i}
                    className={`${i === best ? 'best' : ''}${p.known && p.known < MIN_PERIOD_VISITS ? ' thin' : ''}`}
                    title={p.known ? `${RUT_PERIODS[i]}: ${p.daylight} of ${p.known} buck visits in daylight` : `${RUT_PERIODS[i]}: no buck visits`}
                  >
                    {v === null ? '–' : `${Math.round(v * 100)}%`}
                    <small>{p.visits || ''}</small>
                  </td>
                );
              })}
            </tr>
            {TIME_BANDS.map((band, r) => (
              <tr key={band.label}>
                <th title={band.hours}>
                  {band.label}
                  <small>{band.hours}</small>
                </th>
                {t.grid[r].map((n, i) => (
                  <td
                    key={i}
                    className="rut-cell"
                    style={{ '--heat': n / max } as CSSProperties}
                    title={`${RUT_PERIODS[i]}, ${band.label.toLowerCase()} (${band.hours}): ${n} buck visit${n === 1 ? '' : 's'}`}
                  >
                    {n || ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        The small number under each share is that half month's buck visits; faded shares have fewer than {MIN_PERIOD_VISITS}. Visit counts follow how many cameras were out, so compare the daylight shares more than the counts.
      </p>
    </section>
  );
}
