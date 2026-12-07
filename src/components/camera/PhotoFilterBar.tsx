
import { CONTENT_LABELS, DAY_PART_LABELS, filtersOn, NO_FILTERS, type ContentFilter, type DayPart, type PhotoFilters, type WhenFilter } from '@/lib/photoFilters';

// Filters over the photo grid: when, time of day, and what's in the photo.
export function PhotoFilterBar({
  filters,
  buckNames,
  onChange,
  newestFirst,
  onOrder,
}: {
  filters: PhotoFilters;
  buckNames: string[];
  onChange(f: PhotoFilters): void;
  newestFirst: boolean;
  onOrder(newest: boolean): void;
}) {
  const set = (patch: Partial<PhotoFilters>) => onChange({ ...filters, ...patch });
  const on = filtersOn(filters);
  return (
    <div className="photo-filters">
      <div className="photo-filter-row">
        <label>
          <span>Order</span>
          <select value={newestFirst ? 'newest' : 'oldest'} onChange={(e) => onOrder(e.target.value === 'newest')}>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </select>
        </label>
        <label>
          <span>When</span>
          <select value={filters.when} onChange={(e) => set({ when: e.target.value as WhenFilter })}>
            <option value="any">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="season">This season (since Sep 1)</option>
            <option value="dates">Between dates…</option>
          </select>
        </label>
        {filters.when === 'dates' && (
          <span className="photo-filter-dates">
            <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} aria-label="From date" />
            <span>to</span>
            <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} aria-label="To date" />
          </span>
        )}
        <label>
          <span>Time of day</span>
          <select value={filters.dayPart} onChange={(e) => set({ dayPart: e.target.value as DayPart | 'any' })} title="By where the sun was at the camera: dawn and dusk run from half an hour before sunrise to about an hour after, and the same around sunset">
            <option value="any">Any</option>
            {(Object.keys(DAY_PART_LABELS) as DayPart[]).map((p) => (
              <option key={p} value={p}>
                {DAY_PART_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Named buck</span>
          <select value={filters.buckName ?? ''} onChange={(e) => set({ buckName: e.target.value || null })} disabled={buckNames.length === 0}>
            <option value="">{buckNames.length ? 'Any' : 'None named yet'}</option>
            {buckNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {on > 0 && (
          <button className="link-button photo-filter-clear" onClick={() => onChange(NO_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>
      <div className="photo-filter-chips" role="group" aria-label="What's in the photo">
        {(Object.keys(CONTENT_LABELS) as ContentFilter[]).map((c) => {
          const active = filters.contents.includes(c);
          return (
            <button
              key={c}
              className={active ? 'active' : ''}
              aria-pressed={active}
              onClick={() => set({ contents: active ? filters.contents.filter((x) => x !== c) : [...filters.contents, c] })}
              title={c === 'person' || c === 'vehicle' ? 'Found by the photo scan (MegaDetector)' : 'From your tags'}
            >
              {CONTENT_LABELS[c]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
