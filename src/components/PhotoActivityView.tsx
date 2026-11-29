import { useMemo } from 'react';

import { activityOf, visitsFrom } from '@/lib/photoActivity';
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

  const weekMax = Math.max(1, ...activity.weeks.map((w) => w.visits));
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
        <div className="activity-bars weeks" role="img" aria-label="Deer visits by week">
          {activity.weeks.map((w) => (
            <span key={w.start} className="activity-bar-slot" title={`Week of ${day(w.start)}: ${w.visits} deer visit${w.visits === 1 ? '' : 's'}, ${w.buckVisits} with a buck`}>
              <span className="activity-bar" style={{ height: `${(w.visits / weekMax) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="activity-axis">
          <span>{day(activity.weeks[0].start)}</span>
          {activity.weeks.length > 2 && <span>{day(activity.weeks[Math.floor(activity.weeks.length / 2)].start)}</span>}
          <span>{day(activity.weeks[activity.weeks.length - 1].start)}</span>
        </div>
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
