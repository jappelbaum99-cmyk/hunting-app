

// Which photos the grid shows: a property, a section or area in it, a camera there.
export interface PlaceFilter {
  property?: string;
  spot?: string;
  cameraId?: string;
}

export interface Counts {
  total: number;
  fresh: number;
}

export interface SpotNode extends Counts {
  key: string;
  name: string | null;
  cameras: Map<string, Counts>;
}

export interface PropertyNode extends Counts {
  key: string;
  name: string;
  spots: Map<string, SpotNode>;
}

export function countText(c: Counts): string {
  return c.total ? `${c.total}${c.fresh ? ` · ${c.fresh} new` : ''}` : 'no photos';
}

export function PlaceRow(props: {
  label: string;
  counts: Counts;
  depth: number;
  filter: PlaceFilter;
  current: PlaceFilter;
  onPick(filter: PlaceFilter): void;
  // Rows with rows under them fold open and shut.
  open?: boolean;
  onToggle?(): void;
}) {
  const f = props.filter;
  const c = props.current;
  const selected = f.property === c.property && f.spot === c.spot && f.cameraId === c.cameraId;
  return (
    <li className={`depth-${props.depth}`}>
      {props.onToggle ? (
        <button className={`tree-toggle${props.open ? ' open' : ''}`} onClick={props.onToggle} aria-expanded={props.open} aria-label={`${props.open ? 'Fold up' : 'Open'} ${props.label}`}>
          <svg viewBox="0 0 8 12" width="8" height="12" aria-hidden>
            <path d="M2 1.5 6.5 6 2 10.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <span className="tree-toggle-space" aria-hidden />
      )}
      <button className={`row${selected ? ' selected' : ''}`} onClick={() => props.onPick(f)} title={props.label}>
        <span className="row-title">{props.label}</span>
        <span className="row-detail">{countText(props.counts)}</span>
      </button>
    </li>
  );
}

// One property, its sections and areas, and the cameras in each.
export function PlaceGroup(props: {
  property: PropertyNode;
  cameraName(id: string): string;
  current: PlaceFilter;
  onPick(filter: PlaceFilter): void;
  isOpen(key: string, depth: number): boolean;
  onToggle(key: string): void;
}) {
  const { property } = props;
  const spots = [...property.spots.values()].sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : a.name.localeCompare(b.name)));
  const propertyOpen = props.isOpen(property.key, 0);
  return (
    <>
      <PlaceRow
        label={property.name}
        counts={property}
        depth={0}
        filter={{ property: property.key }}
        current={props.current}
        onPick={props.onPick}
        open={propertyOpen}
        onToggle={() => props.onToggle(property.key)}
      />
      {propertyOpen && spots.map((spot) => {
        const at = { property: property.key, spot: spot.key };
        const spotOpenKey = `${property.key}|${spot.key}`;
        const spotOpen = props.isOpen(spotOpenKey, 1);
        return [
          <PlaceRow
            key={spot.key}
            label={spot.name ?? (property.key === 'none' ? 'Anywhere' : 'Rest of the property')}
            counts={spot}
            depth={1}
            filter={at}
            current={props.current}
            onPick={props.onPick}
            open={spotOpen}
            onToggle={spot.cameras.size ? () => props.onToggle(spotOpenKey) : undefined}
          />,
          ...(spotOpen ? [...spot.cameras.entries()] : []).map(([id, counts]) => (
            <PlaceRow key={spot.key + ':' + id} label={props.cameraName(id)} counts={counts} depth={2} filter={{ ...at, cameraId: id }} current={props.current} onPick={props.onPick} />
          )),
        ];
      })}
    </>
  );
}
