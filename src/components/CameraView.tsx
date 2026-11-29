import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { ConfirmDelete } from '@/components/ConfirmDelete';
import { LocationStats, PhotoActivityView } from '@/components/PhotoActivityView';
import { Icon } from '@/components/Icon';
import {
  cameraPlace,
  expectedPath,
  parsePlaceValue,
  placeChoices,
  placeFolder,
  placeLabel,
  placeOf,
  placeValue,
  propertyKey,
  propertyName,
  samePlace,
  spotKey,
  spotName,
  type Places,
} from '@/lib/photoPlaces';
import { ANIMAL_SCORE, EMPTY_BELOW, importPhotos, judge, kindsOf, photoUrl, sameTally, TALLY_PRESETS, tallyOf, type ImportFile, type ImportProgress } from '@/lib/photos';
import { DEER_KINDS } from '@/lib/reports';
import { CONTENT_LABELS, DAY_PART_LABELS, filtersOn, namedBucks, NO_FILTERS, photoPasses, type ContentFilter, type DayPart, type PhotoFilters, type WhenFilter } from '@/lib/photoFilters';
import type { CameraPhoto, DeerKind, MapMarker, PhotoPlace, PhotoTally } from '@/types/models';

interface CameraViewProps {
  photos: CameraPhoto[];
  cameras: MapMarker[];
  // Properties, sections and areas, for filing photos by where they were taken.
  places: Places;
  library: string | null;
  onSetLibrary(dir: string): void;
  onSavePhotos(photos: CameraPhoto[]): void;
  // A camera that isn't on the map yet: close this view and pin it, then come back.
  onPinNewCamera(name: string): void;
  // Set once a new camera has been pinned, so the import can carry on with it.
  newCameraId: string | null;
  // Open on this camera's photos.
  initialCamera?: string | null;
  newRecord(): { id: string; createdAt: string; updatedAt: string; deletedAt: null };
  onShowCamera(id: string): void;
  onClose(): void;
  // Buck names used before (hunt reports and photos), offered as suggestions.
  buckNames: string[];
}

type StatusFilter = 'new' | 'animal' | 'empty' | 'all';
const STATUS_HINTS: Record<StatusFilter, string> = {
  new: "Photos nobody has looked at yet (the scan wasn't sure, or there was no scan)",
  animal: 'Photos with an animal in them',
  empty: 'Photos with nothing in them, to look over and delete',
  all: 'Every photo',
};

// Which photos the grid shows: a property, a section or area in it, a camera there.
interface PlaceFilter {
  property?: string;
  spot?: string;
  cameraId?: string;
}

interface Counts {
  total: number;
  fresh: number;
}

interface SpotNode extends Counts {
  key: string;
  name: string | null;
  cameras: Map<string, Counts>;
}

interface PropertyNode extends Counts {
  key: string;
  name: string;
  spots: Map<string, SpotNode>;
}

const PAGE = 96;
const BOXES_KEY = 'hunting-hub-photo-boxes';
const LAST_CUSTOM_KEY = 'hunting-hub-last-custom-tag';
const ORDER_KEY = 'hunting-hub-photo-order';
const STATS_KEY = 'hunting-hub-location-stats';
// The Custom… buck list's "New name…" choice.
const NEW_BUCK = '\u0000new';
const LOCATIONS_OPEN_KEY = 'hunting-hub-photo-locations-open';
const QUICK_KINDS: { key: string; kind: DeerKind }[] = [
  { key: 'b', kind: 'buck' },
  { key: 'd', kind: 'doe' },
  { key: 'f', kind: 'fawn' },
  { key: 't', kind: 'turkey' },
];

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Trail Cameras: bring photos in from a card, file them by camera with their
// location stamped in, then review them and set the empty ones aside.
export function CameraView(props: CameraViewProps) {
  const desktop = !!window.hub;
  const [filter, setFilter] = useState<PlaceFilter>(props.initialCamera ? { cameraId: props.initialCamera } : {});
  const [status, setStatus] = useState<StatusFilter>(props.initialCamera ? 'all' : 'new');
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewerIds, setViewerIds] = useState<string[]>([]);
  const [importing, setImporting] = useState<ImportState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Each photo's place, worked out once.
  const placeById = useMemo(() => new Map(props.photos.map((p) => [p.id, placeOf(p, props.places, props.cameras)])), [props.photos, props.places, props.cameras]);
  const placeFor = (photo: CameraPhoto) => placeById.get(photo.id) ?? placeOf(photo, props.places, props.cameras);
  const matches = (photo: CameraPhoto, f: PlaceFilter) => {
    const place = placeFor(photo);
    return (!f.property || propertyKey(place) === f.property) && (!f.spot || spotKey(place) === f.spot) && (!f.cameraId || photo.cameraId === f.cameraId);
  };

  // Property › section or area › camera, with photo counts. Cameras with no
  // photos yet show under where they are now.
  const tree = useMemo(() => {
    const nodes = new Map<string, PropertyNode>();
    const add = (place: PhotoPlace, cameraId: string, photo: CameraPhoto | null) => {
      const pk = propertyKey(place);
      const property = nodes.get(pk) ?? { key: pk, name: propertyName(props.places, place), total: 0, fresh: 0, spots: new Map() };
      nodes.set(pk, property);
      const sk = spotKey(place);
      const spot = property.spots.get(sk) ?? { key: sk, name: spotName(props.places, place), total: 0, fresh: 0, cameras: new Map() };
      property.spots.set(sk, spot);
      const camera = spot.cameras.get(cameraId) ?? { total: 0, fresh: 0 };
      spot.cameras.set(cameraId, camera);
      if (!photo) return;
      for (const c of [property, spot, camera]) {
        c.total += 1;
        if (photo.status === 'new') c.fresh += 1;
      }
    };
    for (const p of props.photos) add(placeById.get(p.id)!, p.cameraId, p);
    for (const c of props.cameras) if (!props.photos.some((p) => p.cameraId === c.id)) add(cameraPlace(props.places, c), c.id, null);
    return [...nodes.values()].sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.name.localeCompare(b.name)));
  }, [props.photos, props.cameras, props.places, placeById]);

  // When it was taken, time of day and what's in it.
  const [photoFilters, setPhotoFilters] = useState<PhotoFilters>(NO_FILTERS);
  // Oldest first (the order they were taken) or newest first. Remembered.
  const [newestFirst, setNewestFirst] = useState(() => localStorage.getItem(ORDER_KEY) === 'newest');
  const changeOrder = (newest: boolean) => {
    setNewestFirst(newest);
    try {
      localStorage.setItem(ORDER_KEY, newest ? 'newest' : 'oldest');
    } catch {
      // Only a convenience.
    }
  };
  const cameraSpot = useMemo(() => new Map(props.cameras.map((c) => [c.id, [c.lng, c.lat] as [number, number]])), [props.cameras]);
  // Photos, or the deer activity counted from them.
  const [view, setView] = useState<'photos' | 'activity'>('photos');
  const activityPlaceOf = useCallback((p: CameraPhoto) => placeById.get(p.id) ?? placeOf(p, props.places, props.cameras), [placeById, props.places, props.cameras]);
  const activitySpotOf = useCallback((id: string) => cameraSpot.get(id) ?? null, [cameraSpot]);
  // The Activity view counts every photo in the Photo Locations pick and the
  // filters, whatever the To review / Animals / Empty tab.
  // A place or camera picked in Photo Locations: its numbers show over the photos.
  const locationPicked = !!(filter.property || filter.cameraId);
  const [statsHidden, setStatsHidden] = useState(() => localStorage.getItem(STATS_KEY) === 'hidden');
  const hideStats = (hidden: boolean) => {
    setStatsHidden(hidden);
    try {
      localStorage.setItem(STATS_KEY, hidden ? 'hidden' : 'shown');
    } catch {
      // Only a convenience.
    }
  };
  const activityPhotos = useMemo(() => {
    if (view !== 'activity' && !(locationPicked && !statsHidden)) return [];
    const now = Date.now();
    return props.photos.filter((p) => matches(p, filter) && photoPasses(p, photoFilters, cameraSpot.get(p.cameraId) ?? null, now));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, props.photos, filter, photoFilters, cameraSpot, placeById, locationPicked, statsHidden]);
  const shown = useMemo(
    () => {
      const now = Date.now();
      return props.photos
        .filter((p) => matches(p, filter) && (status === 'all' || p.status === status) && photoPasses(p, photoFilters, cameraSpot.get(p.cameraId) ?? null, now))
        .sort((a, b) => (newestFirst ? b.takenAt.localeCompare(a.takenAt) : a.takenAt.localeCompare(b.takenAt)));
    },
    [props.photos, filter, status, placeById, photoFilters, cameraSpot, newestFirst],
  );
  const choices = useMemo(() => placeChoices(props.places), [props.places]);
  // Photo Locations: which rows are folded open. Properties start open,
  // sections and areas closed; what you change is remembered.
  const [flipped, setFlipped] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCATIONS_OPEN_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const isOpen = (key: string, depth: number) => flipped.includes(key) !== (depth === 0) || (depth === 1 && filter.cameraId !== undefined && key.endsWith('|' + (filter.spot ?? '')) && key.startsWith((filter.property ?? '') + '|'));
  // Picking a place in Photo Locations. On To review with nothing left to review
  // there, show all its photos instead of an empty page.
  const pickPlace = (next: PlaceFilter) => {
    setFilter(next);
    setPage(0);
    if (status === 'new' && !props.photos.some((p) => p.status === 'new' && matches(p, next))) setStatus('all');
  };
  // The picked place's name, e.g. "Property 1 › High Longview › Creek Cam".
  const locationTitle = () => {
    const property = tree.find((p) => p.key === filter.property);
    const spot = filter.spot ? property?.spots.get(filter.spot) : undefined;
    const parts = [property?.name, spot ? (spot.name ?? (property?.key === 'none' ? 'Anywhere' : 'Rest of the property')) : null, filter.cameraId ? cameraName(filter.cameraId) : null];
    return parts.filter((p): p is string => !!p).join(' › ') || 'This place';
  };
  const toggleOpen = (key: string) => {
    const next = flipped.includes(key) ? flipped.filter((k) => k !== key) : [...flipped, key];
    setFlipped(next);
    try {
      localStorage.setItem(LOCATIONS_OPEN_KEY, JSON.stringify(next));
    } catch {
      // Only a convenience.
    }
  };
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pageItems = shown.slice(page * PAGE, page * PAGE + PAGE);
  const selected = props.photos.find((p) => p.id === selectedId) ?? null;
  const cameraName = (id: string) => props.cameras.find((c) => c.id === id)?.name ?? 'Removed camera';

  useEffect(() => setPage(0), [filter, status]);

  // The photos being looked through, fixed when one is opened. A photo tagged
  // while reviewing leaves To review but stays here, so you can go back and change it.
  const viewerAt = selected ? viewerIds.indexOf(selected.id) : -1;
  const step = (by: number) => {
    const next = viewerIds[viewerAt + by];
    if (next) setSelectedId(next);
  };
  // Changing a photo; when reviewing "new" photos, move on to the next one.
  const update = (photo: CameraPhoto, patch: Partial<CameraPhoto>, advance = false) => {
    props.onSavePhotos([{ ...photo, ...patch }]);
    if (advance) setSelectedId(viewerIds[viewerIds.indexOf(photo.id) + 1] ?? null);
  };
  // Counts per kind ("2 does, 1 buck"); any count makes it an animal photo.
  const setTally = (photo: CameraPhoto, tally: PhotoTally[], advance = false) => {
    const kept = tally.filter((t) => t.count > 0);
    update(photo, { tally: kept, kinds: kindsOf(kept), status: kept.length ? 'animal' : photo.status }, advance);
  };
  // Deleting photos: the files go to the Recycle Bin, and the photos are marked
  // deleted (kept in the hub's records, not shown).
  const [deleting, setDeleting] = useState<string | null>(null);
  const deletePhotos = async (list: CameraPhoto[]) => {
    if (!window.hub || list.length === 0) return;
    setDeleting(`Deleting ${list.length} photo${list.length === 1 ? '' : 's'}…`);
    try {
      const gone = new Set(await window.hub.trashLibraryPhotos(list.map((p) => p.file)));
      const at = new Date().toISOString();
      const done = list.filter((p) => gone.has(p.file));
      if (done.length) props.onSavePhotos(done.map((p) => ({ ...p, deletedAt: at })));
      setDeleting(done.length === list.length ? null : `${list.length - done.length} couldn't be deleted (open in another program?).`);
    } catch (error) {
      setDeleting(error instanceof Error ? error.message : String(error));
    }
  };
  const markEmpty = (photo: CameraPhoto) => update(photo, { status: 'empty', kinds: [], tally: [] }, status === 'new');
  // Sets the photo's tags to a preset. Pressing the one already set clears it.
  const applyPreset = (photo: CameraPhoto, index: number) => {
    const { tally } = TALLY_PRESETS[index];
    if (sameTally(tallyOf(photo), tally)) setTally(photo, []);
    else setTally(photo, tally, status === 'new');
  };
  const addOne = (photo: CameraPhoto, kind: DeerKind) => {
    const tally = tallyOf(photo);
    const i = tally.findIndex((t) => t.kind === kind && !t.buckName);
    setTally(photo, i >= 0 ? tally.map((t, n) => (n === i ? { ...t, count: t.count + 1 } : t)) : [...tally, { kind, count: 1, buckName: null }]);
  };

  // Custom tag: type how many of each (5 does, 2 bucks...). The last one used
  // becomes a quick tag (6) in the bar, named bucks and all. Remembered.
  const [lastCustom, setLastCustom] = useState<PhotoTally[] | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAST_CUSTOM_KEY) ?? 'null') as PhotoTally[] | null;
      return Array.isArray(saved) && saved.length ? saved : null;
    } catch {
      return null;
    }
  });
  const rememberCustom = (tally: PhotoTally[]) => {
    if (!tally.length || TALLY_PRESETS.some((p) => sameTally(p.tally, tally))) return;
    setLastCustom(tally);
    try {
      localStorage.setItem(LAST_CUSTOM_KEY, JSON.stringify(tally));
    } catch {
      // Only a convenience.
    }
  };
  // The last custom tag on a photo; pressing it again when it's already set clears it.
  const applyLastCustom = (photo: CameraPhoto) => {
    if (!lastCustom) return;
    if (sameTally(tallyOf(photo), lastCustom)) setTally(photo, []);
    else setTally(photo, lastCustom, status === 'new');
  };
  const [customFor, setCustomFor] = useState<string | null>(null);
  // MegaDetector's boxes on the open photo; off when they hide the animal. Remembered.
  const [boxesOn, setBoxesOn] = useState(() => localStorage.getItem(BOXES_KEY) !== 'off');
  const toggleBoxes = () => {
    const next = !boxesOn;
    setBoxesOn(next);
    try {
      localStorage.setItem(BOXES_KEY, next ? 'on' : 'off');
    } catch {
      // Only a convenience.
    }
  };

  // Keys while a photo is open: E empty, A animal, 1-5 presets, C custom, H boxes, B/D/F/T add one, arrows to move.
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (event: KeyboardEvent) => {
    if (!selected || (event.target as HTMLElement).closest('input, textarea, select')) return;
    const key = event.key.toLowerCase();
    if (key === 'arrowright' || key === 'arrowdown') step(1);
    else if (key === 'arrowleft' || key === 'arrowup') step(-1);
    else if (key === 'e') markEmpty(selected);
    else if (key === 'a') update(selected, { status: 'animal' }, status === 'new');
    else if (key === 'escape') setSelectedId(null);
    else if (key === '6' && lastCustom) applyLastCustom(selected);
    else if (key === 'c') setCustomFor(selected.id);
    else if (key === 'h') toggleBoxes();
    else if (TALLY_PRESETS[Number(key) - 1]) applyPreset(selected, Number(key) - 1);
    else {
      const quick = QUICK_KINDS.find((q) => q.key === key);
      if (!quick) return;
      addOne(selected, quick.kind);
    }
    event.preventDefault();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // MegaDetector: whether the model is on this PC, its download, and a scan in progress.
  const [detector, setDetector] = useState<{ ready: boolean; bytes: number } | null>(null);
  const [download, setDownload] = useState<{ received: number; total: number } | null>(null);
  const [scan, setScan] = useState<{ done: number; total: number; animals: number; empty: number; unsure: number } | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const stopScan = useRef(false);
  useEffect(() => {
    void window.hub?.detectorStatus().then(setDetector);
  }, []);
  const unscanned = props.photos.filter((p) => p.status === 'new' && !p.detections);

  const getModel = async () => {
    const hub = window.hub!;
    setDetectError(null);
    setDownload({ received: 0, total: detector?.bytes ?? 0 });
    const stop = hub.onDetectorProgress((received, total) => setDownload({ received, total }));
    try {
      setDetector(await hub.downloadDetector());
    } catch (e) {
      setDetectError(e instanceof Error ? e.message : String(e));
    } finally {
      stop();
      setDownload(null);
    }
  };

  // Looks at each photo not reviewed yet: clear animals and clear empties are
  // sorted; anything in between stays in To review.
  const findEmpties = async () => {
    const hub = window.hub!;
    const list = [...unscanned];
    stopScan.current = false;
    setDetectError(null);
    const tally = { done: 0, total: list.length, animals: 0, empty: 0, unsure: 0 };
    setScan({ ...tally });
    let batch: CameraPhoto[] = [];
    for (const photo of list) {
      if (stopScan.current) break;
      try {
        const result = await hub.detectPhoto(photo.file);
        const ai = judge(result.detections);
        batch.push({ ...photo, detections: result.detections, ai, status: ai === 'animal' ? 'animal' : ai === 'empty' ? 'empty' : 'new' });
        if (ai === 'animal') tally.animals += 1;
        else if (ai === 'empty') tally.empty += 1;
        else tally.unsure += 1;
      } catch (e) {
        setDetectError(e instanceof Error ? e.message : String(e));
      }
      tally.done += 1;
      setScan({ ...tally });
      if (batch.length >= 20) {
        props.onSavePhotos(batch);
        batch = [];
      }
    }
    props.onSavePhotos(batch);
    setScan({ ...tally, total: tally.done });
  };

  // Photos not in the folder they belong in: empties go to their camera's Empty
  // folder, and photos whose place changed (or that came in before places) go
  // under <Property>/<Section or area>/<Camera>. Each one records where it went.
  const misplaced = props.photos
    .map((p) => ({ photo: p, to: expectedPath(p, props.places, props.cameras) }))
    .filter((m): m is { photo: CameraPhoto; to: string } => !!m.to && m.to !== m.photo.file);
  const organize = async () => {
    const hub = window.hub;
    if (!hub) return;
    const moves = misplaced;
    setBusy(`Moving ${moves.length} photos…`);
    const moved: CameraPhoto[] = [];
    for (const { photo, to } of moves) {
      try {
        await hub.moveLibraryPhoto(photo.file, to);
        // Pin down its place too, so moving the camera later doesn't move it again.
        moved.push({ ...photo, file: to, place: placeFor(photo) });
      } catch {
        // Leave it where it is; it'll be tried again next time.
      }
      if (moved.length % 50 === 0) setBusy(`Moving photos… ${moved.length} of ${moves.length}`);
    }
    props.onSavePhotos(moved);
    setBusy(moved.length === moves.length ? null : `Moved ${moved.length} of ${moves.length}. The rest are open elsewhere or missing.`);
  };
  const emptiesToMove = misplaced.filter((m) => m.photo.status === 'empty' && !m.photo.file.includes('/Empty/')).length;

  if (!desktop) {
    return (
      <div className="camera-view">
        <CameraHeader onClose={props.onClose} />
        <p className="camera-empty">Sorting trail camera photos works in the desktop app, where it can read your photo folders.</p>
      </div>
    );
  }

  if (!props.library) return <LibrarySetup onSetLibrary={props.onSetLibrary} onClose={props.onClose} />;

  return (
    <div className="camera-view">
      <CameraHeader onClose={props.onClose} />
      <div className="camera-body">
        <aside className="camera-side">
          <button className="primary camera-import" onClick={() => setImporting({ step: 'pick' })} disabled={!!importing && importing.step === 'sorting'}>
            <Icon name="send" size={16} /> Import photos
          </button>

          <div className="detector-box">
            <strong>Find empties automatically</strong>
            {detector && !detector.ready && !download && (
              <>
                <span className="hint">Uses MegaDetector, a free model from Microsoft that runs on this PC. One-time download, {Math.round(detector.bytes / 1e6)} MB.</span>
                <button onClick={() => void getModel()}>Download MegaDetector</button>
              </>
            )}
            {download && (
              <>
                <span className="hint">
                  Downloading… {Math.round(download.received / 1e6)} of {Math.round(download.total / 1e6)} MB
                </span>
                <div className="import-bar">
                  <span style={{ width: `${(download.received / Math.max(1, download.total)) * 100}%` }} />
                </div>
              </>
            )}
            {detector?.ready && !scan && (
              <button className="primary" disabled={unscanned.length === 0} onClick={() => void findEmpties()}>
                {unscanned.length ? `Find empties (${unscanned.length.toLocaleString()} photos)` : 'All photos checked'}
              </button>
            )}
            {scan && (
              <>
                <div className="import-bar">
                  <span style={{ width: `${(scan.done / Math.max(1, scan.total)) * 100}%` }} />
                </div>
                <span className="hint">
                  {scan.done} of {scan.total} · {scan.animals} animals · {scan.empty} empty · {scan.unsure} not sure
                </span>
                {scan.done < scan.total ? (
                  <button onClick={() => (stopScan.current = true)}>Stop</button>
                ) : (
                  <button onClick={() => setScan(null)}>Done</button>
                )}
              </>
            )}
            {detectError && <span className="error-text">{detectError}</span>}
          </div>

          <h3>Filters</h3>
          {/* Which photos: still to look at, ones with animals, empty ones, or all. */}
          <div className="review-chips" role="group" aria-label="Which photos">
            {(['new', 'empty', 'all'] as StatusFilter[]).map((st) => (
              <button key={st} className={status === st ? 'active' : ''} aria-pressed={status === st} onClick={() => setStatus(st)} title={STATUS_HINTS[st]}>
                {st === 'new' ? 'To review' : st === 'animal' ? 'Animals' : st === 'empty' ? 'Empty' : 'All'}
              </button>
            ))}
          </div>
          <PhotoFilterBar
            filters={photoFilters}
            buckNames={[...new Set([...props.buckNames, ...namedBucks(props.photos)])].sort((a, b) => a.localeCompare(b))}
            newestFirst={newestFirst}
            onOrder={changeOrder}
            onChange={(next) => {
              // What's in a photo is only known once it's tagged: show tagged photos too.
              if (next.contents.length + (next.buckName ? 1 : 0) > photoFilters.contents.length + (photoFilters.buckName ? 1 : 0) && (status === 'new' || status === 'empty')) setStatus('all');
              setPhotoFilters(next);
            }}
          />
          <h3 className="locations-head">
            Photo Locations
            {statsHidden && (
              <button className="link-button" onClick={() => hideStats(false)} title="Show the numbers and charts for the place you pick">
                Show stats
              </button>
            )}
          </h3>
          <ul className="camera-list">
            <PlaceRow label="All photos" counts={{ total: props.photos.length, fresh: 0 }} depth={0} filter={{}} current={filter} onPick={pickPlace} />
            {tree.map((property) => (
              <PlaceGroup key={property.key} property={property} cameraName={cameraName} current={filter} onPick={pickPlace} isOpen={isOpen} onToggle={toggleOpen} />
            ))}
          </ul>
          {props.cameras.length === 0 && <p className="hint">No trail cameras yet. Import photos and you'll be asked to pin the camera.</p>}

          <div className="camera-library">
            <span className="hint">Photos are kept in</span>
            <code title={props.library}>{props.library}</code>
            <div className="phone-buttons">
              <button onClick={() => void window.hub?.openLibraryFolder()}>Open folder</button>
              <button
                onClick={() =>
                  void window.hub?.pickFolder('library').then((dir) => {
                    if (dir) props.onSetLibrary(dir);
                  })
                }
              >
                Change
              </button>
            </div>
          </div>

          {misplaced.length > 0 && (
            <>
              <button className="camera-organize" onClick={() => void organize()} disabled={!!busy}>
                Move {misplaced.length} photo{misplaced.length === 1 ? '' : 's'} into their folders
              </button>
              <p className="hint">
                {emptiesToMove > 0 && `${emptiesToMove} empty to Empty folders. `}
                {misplaced.length > emptiesToMove && `${misplaced.length - emptiesToMove} into folders for their property, section or area.`}
              </p>
            </>
          )}
          {busy && <p className="hint">{busy}</p>}
        </aside>

        <section className="camera-main">
          {importing ? (
            <ImportFlow
              state={importing}
              setState={setImporting}
              cameras={props.cameras}
              photos={props.photos}
              newCameraId={props.newCameraId}
              places={props.places}
              choices={choices}
              newRecord={props.newRecord}
              onPinNewCamera={props.onPinNewCamera}
              onImported={(records, cameraId) => {
                props.onSavePhotos(records);
                setFilter({ cameraId });
                setStatus('new');
              }}
            />
          ) : (
            <>
              <div className="camera-toolbar">
                <div className="review-chips view-switch" role="group" aria-label="Photos or activity">
                  <button className={view === 'photos' ? 'active' : ''} aria-pressed={view === 'photos'} onClick={() => setView('photos')}>
                    Photos
                  </button>
                  <button className={view === 'activity' ? 'active' : ''} aria-pressed={view === 'activity'} onClick={() => setView('activity')} title="Deer activity from the tagged photos: where, which weeks, what time of day, and named bucks">
                    Activity
                  </button>
                </div>
                {view === 'photos' && status === 'empty' && shown.length > 0 && window.hub && (
                  <span className="empty-delete">
                    <ConfirmDelete
                      label={`Delete these ${shown.length} photo${shown.length === 1 ? '' : 's'}`}
                      question={`Move ${shown.length} empty photo${shown.length === 1 ? '' : 's'} to the Recycle Bin?`}
                      onDelete={() => void deletePhotos(shown)}
                    />
                  </span>
                )}
                {deleting && <span className="muted">{deleting}</span>}
                <span className="muted">
                  {view === 'activity' ? activityPhotos.length : shown.length} photo{(view === 'activity' ? activityPhotos.length : shown.length) === 1 ? '' : 's'}
                  {filter.cameraId && (
                    <>
                      {' '}
                      ·{' '}
                      <button className="link-button" onClick={() => props.onShowCamera(filter.cameraId!)}>
                        show camera on map
                      </button>
                    </>
                  )}
                </span>
              </div>
              {view === 'activity' && (
                <PhotoActivityView
                  photos={activityPhotos}
                  placeOf={activityPlaceOf}
                  spotOf={activitySpotOf}
                  placeLabel={(place) => placeLabel(props.places, place)}
                  onPickBuck={(name) => {
                    setPhotoFilters({ ...photoFilters, buckName: name });
                    setStatus('all');
                    setView('photos');
                  }}
                />
              )}
              {view === 'photos' && locationPicked && !statsHidden && (
                <LocationStats
                  title={locationTitle()}
                  photos={activityPhotos}
                  placeOf={activityPlaceOf}
                  spotOf={activitySpotOf}
                  onOpenActivity={() => setView('activity')}
                  onPickBuck={(name) => {
                    setPhotoFilters({ ...photoFilters, buckName: name });
                    setStatus('all');
                  }}
                  onHide={() => hideStats(true)}
                />
              )}
              {view === 'photos' && status === 'new' && shown.length > 0 && (
                <p className="hint camera-keys">
                  Click a photo to open it full size. Keys: <kbd>E</kbd> empty · <kbd>A</kbd> animal · <kbd>1</kbd>–<kbd>5</kbd> quick tags · <kbd>B</kbd> <kbd>D</kbd> <kbd>F</kbd> <kbd>T</kbd> add a buck, doe, fawn or turkey · <kbd>C</kbd> custom count · <kbd>6</kbd> last custom · <kbd>H</kbd> hide boxes · arrows to move.
                </p>
              )}
              {view === 'activity' ? null : shown.length === 0 ? (
                <p className="camera-empty">
                  {!props.photos.length
                    ? 'No photos yet. Use Import photos to bring in a card.'
                    : status !== 'all'
                      ? (
                          <>
                            {status === 'new' ? 'Nothing to review here.' : 'No empty photos here.'}{' '}
                            <button className="link-button" onClick={() => setStatus('all')}>
                              Show all photos
                            </button>
                          </>
                        )
                      : 'No photos here match the filters.'}
                </p>
              ) : (
                <div className="photo-grid">
                  {pageItems.map((p) => (
                    <button key={p.id} className={`photo-tile ${p.status}${p.id === selectedId ? ' selected' : ''}`} onClick={() => {
                        setViewerIds(shown.map((s) => s.id));
                        setSelectedId(p.id);
                      }}>
                      <img src={photoUrl(p.file, true)} alt="" loading="lazy" decoding="async" />
                      <span className="photo-caption">
                        {shortDate(p.takenAt)}
                        {tallyOf(p).length > 0 && ` · ${tallySummary(tallyOf(p))}`}
                        {p.status === 'empty' && ' · empty'}
                        {p.status === 'new' && p.ai === 'unsure' && ' · not sure'}
                        {p.status === 'new' && p.ai === 'person' && ' · person?'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {view === 'photos' && pages > 1 && (
                <div className="camera-pages">
                  <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <span className="muted">
                    Page {page + 1} of {pages}
                  </span>
                  <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {selected &&
          !importing &&
          createPortal(
            <div className="photo-viewer" role="dialog" aria-label="Photo">
              <PhotoFrame key={selected.id} photo={selected} alt={`Photo from ${cameraName(selected.cameraId)}`} showBoxes={boxesOn} />

              <div className="viewer-bar viewer-top">
                <div className="viewer-info">
                  <strong>{placeLabel(props.places, placeFor(selected))}</strong>
                  <span className="muted">
                    {cameraName(selected.cameraId)} · {new Date(selected.takenAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </div>
                <div className="viewer-nav">
                  <button onClick={() => step(-1)} disabled={viewerAt <= 0} title="Left arrow">
                    Previous
                  </button>
                  <span className="muted">
                    {viewerAt + 1} of {viewerIds.length}
                  </span>
                  <button onClick={() => step(1)} disabled={viewerAt >= viewerIds.length - 1} title="Right arrow">
                    Next
                  </button>
                  {(selected.detections ?? []).some((d) => d.score >= EMPTY_BELOW) && (
                    <button className={boxesOn ? 'active' : ''} aria-pressed={boxesOn} onClick={toggleBoxes} title="Show or hide the photo scan's boxes (H)">
                      Boxes <kbd>H</kbd>
                    </button>
                  )}
                  <button className="icon" onClick={() => setSelectedId(null)} aria-label="Close photo" title="Esc">
                    <Icon name="close" size={18} />
                  </button>
                </div>
              </div>

              {window.hub && (
                <div className="viewer-bar viewer-delete">
                  <ConfirmDelete
                    key={selected.id}
                    question="Move this photo to the Recycle Bin?"
                    onDelete={() => {
                      const next = viewerIds[viewerIds.indexOf(selected.id) + 1] ?? viewerIds[viewerIds.indexOf(selected.id) - 1] ?? null;
                      void deletePhotos([selected]).then(() => setSelectedId(next));
                    }}
                  />
                </div>
              )}
              <div className="viewer-bar viewer-bottom">
                <div className="viewer-tags">{tallySummary(tallyOf(selected)) || (selected.status === 'empty' ? 'Empty' : 'Nothing tagged')}</div>
                <div className="viewer-presets">
                  <button className={selected.status === 'empty' ? 'active' : ''} onClick={() => markEmpty(selected)}>
                    Empty <kbd>E</kbd>
                  </button>
                  <button className={selected.status === 'animal' && tallyOf(selected).length === 0 ? 'active' : ''} onClick={() => update(selected, { status: 'animal' }, status === 'new')}>
                    Animal <kbd>A</kbd>
                  </button>
                  <span className="line-edit-divider" />
                  {TALLY_PRESETS.map((preset, i) => (
                    <button key={preset.label} className={sameTally(tallyOf(selected), preset.tally) ? 'active' : ''} onClick={() => applyPreset(selected, i)}>
                      {preset.label} <kbd>{i + 1}</kbd>
                    </button>
                  ))}
                  {lastCustom && (
                    <button className={`last-custom${sameTally(tallyOf(selected), lastCustom) ? ' active' : ''}`} onClick={() => applyLastCustom(selected)} title="The last custom tag you used">
                      {tallySummary(lastCustom)} <kbd>6</kbd>
                    </button>
                  )}
                  <button
                    className={customFor === selected.id || (tallyOf(selected).length > 0 && !TALLY_PRESETS.some((p) => sameTally(tallyOf(selected), p.tally)) && !(lastCustom && sameTally(tallyOf(selected), lastCustom))) ? 'active' : ''}
                    onClick={() => setCustomFor(customFor === selected.id ? null : selected.id)}
                  >
                    Custom… <kbd>C</kbd>
                  </button>
                </div>
                {customFor === selected.id && (
                  <CustomTally
                    key={selected.id}
                    tally={tallyOf(selected)}
                    notes={selected.notes ?? ''}
                    buckNames={props.buckNames}
                    onSave={(tally, notes) => {
                      setCustomFor(null);
                      const kept = tally.filter((t) => t.count > 0 && !(t.kind === 'buck' && t.buckName === ''));
                      rememberCustom(kept);
                      update(
                        selected,
                        { tally: kept, kinds: kindsOf(kept), status: kept.length ? 'animal' : selected.status, notes: notes.trim() || null },
                        status === 'new' && kept.length > 0,
                      );
                    }}
                    onCancel={() => setCustomFor(null)}
                    more={
                      <>
                        <PlacePicker
                          photo={selected}
                          place={placeFor(selected)}
                          choices={choices}
                          others={props.photos.filter((p) => p.batchId === selected.batchId && p.id !== selected.id && !samePlace(placeFor(p), placeFor(selected)))}
                          onChange={(list, place) => props.onSavePhotos(list.map((p) => ({ ...p, place })))}
                        />
                        <p className="hint photo-file" title={selected.file}>
                          {selected.file} · from {selected.originalName}{' '}
                          <button type="button" className="link-button" onClick={() => void window.hub?.openLibraryFolder(selected.file.split('/').slice(0, -1).join('/'))}>
                            Show in folder
                          </button>
                        </p>
                      </>
                    }
                  />
                )}
              </div>

            </div>,
            document.body,
          )}
      </div>
    </div>
  );
}

// Custom tag: how many of each kind, typed in. Named bucks already tagged stay.
function CustomTally({
  tally,
  notes: startNotes,
  buckNames,
  onSave,
  onCancel,
  more,
}: {
  tally: PhotoTally[];
  notes: string;
  buckNames: string[];
  onSave(tally: PhotoTally[], notes: string): void;
  onCancel(): void;
  // Where it's filed and its file, under the rest.
  more?: ReactNode;
}) {
  const kinds = Object.keys(DEER_KINDS) as DeerKind[];
  const plain = (t: PhotoTally) => !(t.kind === 'buck' && t.buckName != null);
  const [named, setNamed] = useState<PhotoTally[]>(() => tally.filter((t) => !plain(t)));
  // Rows where a new name is being typed (not one from the list).
  const [typing, setTyping] = useState<boolean[]>(() => tally.filter((t) => !plain(t)).map((t) => !!t.buckName && !buckNames.includes(t.buckName)));
  const addBuck = () => {
    setNamed([...named, { kind: 'buck', count: 1, buckName: '' }]);
    setTyping([...typing, buckNames.length === 0]);
  };
  const removeBuck = (i: number) => {
    setNamed(named.filter((_, n) => n !== i));
    setTyping(typing.filter((_, n) => n !== i));
  };
  const nameBuck = (i: number, name: string) => setNamed(named.map((x, n) => (n === i ? { ...x, buckName: name } : x)));
  const [notes, setNotes] = useState(startNotes);
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(kinds.map((k) => [k, String(tally.filter((t) => t.kind === k && plain(t)).reduce((n, t) => n + t.count, 0) || '')])),
  );
  const save = () => {
    const picked = kinds.map((kind) => ({ kind, count: Math.max(0, Math.min(99, Math.floor(Number(counts[kind]) || 0))) })).filter((t) => t.count > 0);
    onSave([...named.filter((t) => (t.buckName ?? '').trim()).map((t) => ({ ...t, buckName: (t.buckName ?? '').trim() })), ...picked], notes);
  };
  const bump = (kind: DeerKind, by: number) => setCounts((c) => ({ ...c, [kind]: String(Math.max(0, (Number(c[kind]) || 0) + by) || '') }));
  return (
    <form
      className="custom-tally"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="custom-tally-grid">
        {kinds.map((kind, i) => (
          <label key={kind} className="custom-tally-cell" style={{ '--deer': DEER_KINDS[kind].color } as CSSProperties}>
            <span className="custom-tally-name">
              {DEER_KINDS[kind].deer ? <span className="type-dot" style={{ background: DEER_KINDS[kind].color }} /> : <Icon name={DEER_KINDS[kind].icon} size={14} />}
              {DEER_KINDS[kind].plural.replace(/^./, (c) => c.toUpperCase())}
            </span>
            <span className="custom-tally-input">
              <button type="button" onClick={() => bump(kind, -1)} aria-label={`One fewer ${DEER_KINDS[kind].label}`} tabIndex={-1}>
                <Icon name="minus" size={12} />
              </button>
              <input
                type="number"
                min={0}
                max={99}
                inputMode="numeric"
                placeholder="0"
                value={counts[kind]}
                onChange={(e) => setCounts({ ...counts, [kind]: e.target.value })}
                onFocus={(e) => e.currentTarget.select()}
                autoFocus={kind === 'doe' || (i === 0 && !kinds.includes('doe'))}
              />
              <button type="button" onClick={() => bump(kind, 1)} aria-label={`One more ${DEER_KINDS[kind].label}`} tabIndex={-1}>
                <Icon name="plus" size={12} />
              </button>
            </span>
          </label>
        ))}
      </div>
      <div className="custom-tally-named">
        {named.map((t, i) => (
          <span key={i} className="custom-tally-buck">
            <span className="type-dot" style={{ background: DEER_KINDS.buck.color }} />
            {typing[i] ? (
              <input
                type="text"
                placeholder="New buck's name, e.g. Big 8"
                value={t.buckName ?? ''}
                onChange={(e) => nameBuck(i, e.target.value)}
                autoFocus
              />
            ) : (
              <select
                value={t.buckName ?? ''}
                onChange={(e) => {
                  if (e.target.value === NEW_BUCK) {
                    nameBuck(i, '');
                    setTyping(typing.map((x, n) => (n === i ? true : x)));
                  } else nameBuck(i, e.target.value);
                }}
                autoFocus={t.buckName === ''}
                aria-label="Which buck"
              >
                <option value="">Pick a buck…</option>
                {buckNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value={NEW_BUCK}>New name…</option>
              </select>
            )}
            <button type="button" className="icon" aria-label="Remove this buck" onClick={() => removeBuck(i)}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        <button type="button" className="link-button" onClick={addBuck}>
          + {named.length ? 'Another named buck' : 'Named buck'}
        </button>
      </div>
      <input type="text" className="custom-tally-notes" placeholder="Notes (e.g. big 8, same buck as last week)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      {more && <div className="custom-tally-more">{more}</div>}
      <div className="custom-tally-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save <kbd>Enter</kbd>
        </button>
      </div>
    </form>
  );
}

const MAX_ZOOM = 8;

// The photo as large as the window allows, with MegaDetector's boxes on it
// (unless turned off). Scroll to zoom in where the pointer is, drag to move
// around, double-click to zoom in there or back out.
function PhotoFrame({ photo, alt, showBoxes }: { photo: CameraPhoto; alt: string; showBoxes: boolean }) {
  const [ratio, setRatio] = useState(16 / 9);
  const frameRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  // Zoom to `scale` keeping the point (px, py) of the frame where it is, and
  // keep the photo covering the frame.
  const zoomTo = (scale: number, px: number, py: number) => {
    const frame = frameRef.current;
    if (!frame) return;
    const { width, height } = frame.getBoundingClientRect();
    const z = zoomRef.current;
    const s = Math.min(MAX_ZOOM, Math.max(1, scale));
    const x = px - (px - z.x) * (s / z.scale);
    const y = py - (py - z.y) * (s / z.scale);
    setZoom(clampZoom({ scale: s, x, y }, width, height));
  };
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = frame.getBoundingClientRect();
      zoomTo(zoomRef.current.scale * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="viewer-stage">
      <div
        ref={frameRef}
        className={`photo-frame${zoom.scale > 1 ? ' zoomed' : ''}`}
        style={{ width: `min(100vw, calc(100vh * ${ratio}))`, aspectRatio: ratio }}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (zoom.scale > 1) setZoom({ scale: 1, x: 0, y: 0 });
          else zoomTo(3, e.clientX - r.left, e.clientY - r.top);
        }}
        onPointerDown={(e) => {
          if (zoom.scale <= 1 || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: zoom.x, y: zoom.y, startX: e.clientX, startY: e.clientY };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = e.currentTarget.getBoundingClientRect();
          setZoom(clampZoom({ scale: zoom.scale, x: d.x + e.clientX - d.startX, y: d.y + e.clientY - d.startY }, r.width, r.height));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="photo-zoom" style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`, '--zoom': zoom.scale } as CSSProperties}>
        <img src={photoUrl(photo.file)} alt={alt} draggable={false} onLoad={(e) => e.currentTarget.naturalHeight > 0 && setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
        {showBoxes && (photo.detections ?? []).filter((d) => d.score >= EMPTY_BELOW).map((d, i) => (
          <span
            key={i}
            className={`photo-box ${d.label}${d.score < ANIMAL_SCORE ? ' weak' : ''}`}
            style={{ left: `${d.box[0] * 100}%`, top: `${d.box[1] * 100}%`, width: `${d.box[2] * 100}%`, height: `${d.box[3] * 100}%` }}
          >
            <span>
              {d.label} {Math.round(d.score * 100)}%
            </span>
          </span>
        ))}
        </div>
        {zoom.scale > 1 && (
          <button className="zoom-readout" onClick={() => setZoom({ scale: 1, x: 0, y: 0 })} title="Back to the whole photo (or double-click)">
            {zoom.scale.toFixed(1)}× · Whole photo
          </button>
        )}
      </div>
    </div>
  );
}

// Keeps a zoomed photo covering its frame (no empty edges).
function clampZoom(z: { scale: number; x: number; y: number }, width: number, height: number) {
  return {
    scale: z.scale,
    x: Math.min(0, Math.max(width - width * z.scale, z.x)),
    y: Math.min(0, Math.max(height - height * z.scale, z.y)),
  };
}

function CameraHeader({ onClose }: { onClose(): void }) {
  return (
    <header className="camera-header">
      <h2>
        <Icon name="camera" size={22} /> Trail Cameras
      </h2>
      <button className="icon" onClick={onClose} aria-label="Close trail cameras">
        <Icon name="close" size={18} />
      </button>
    </header>
  );
}

// First run: pick where photos are kept, away from OneDrive.
function LibrarySetup({ onSetLibrary, onClose }: { onSetLibrary(dir: string): void; onClose(): void }) {
  const [suggested, setSuggested] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void window.hub?.defaultPhotoLibrary().then(setSuggested);
  }, []);
  const use = (dir: string) =>
    window.hub
      ?.setPhotoLibrary(dir)
      .then(onSetLibrary)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  return (
    <div className="camera-view">
      <CameraHeader onClose={onClose} />
      <div className="camera-setup">
        <h3>Where should photos be kept?</h3>
        <p>
          Imported photos are copied here and sorted by camera and month. Pick a folder with plenty of space. Avoid OneDrive folders like Documents or
          Pictures: the free OneDrive plan fills up fast with trail camera photos.
        </p>
        {suggested && (
          <button className="primary" onClick={() => void use(suggested)}>
            Use {suggested}
          </button>
        )}
        <button
          onClick={() =>
            void window.hub
              ?.pickFolder('library')
              .then((dir) => {
                if (dir) void use(dir);
              })
              .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
          }
        >
          Choose another folder…
        </button>
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}

type ImportState =
  | { step: 'pick' }
  // place: where to file them; null means where the camera is.
  | { step: 'camera'; source: string; files: ImportFile[]; cameraId: string | null; newName: string; place: PhotoPlace | null }
  | { step: 'sorting'; source: string; files: ImportFile[]; cameraId: string; progress: ImportProgress }
  | { step: 'done'; cameraId: string; place: PhotoPlace; progress: ImportProgress };

// Import: pick the card's folder, say which camera, then sort.
function ImportFlow(props: {
  state: ImportState;
  setState(next: ImportState | null): void;
  cameras: MapMarker[];
  photos: CameraPhoto[];
  newCameraId: string | null;
  places: Places;
  choices: { place: PhotoPlace; label: string }[];
  newRecord(): { id: string; createdAt: string; updatedAt: string; deletedAt: null };
  onPinNewCamera(name: string): void;
  onImported(records: CameraPhoto[], cameraId: string): void;
}) {
  const { state, setState } = props;
  const cancel = useRef(false);
  const [error, setError] = useState<string | null>(null);

  // Coming back from pinning a new camera: pick it.
  useEffect(() => {
    if (props.newCameraId && state.step === 'camera' && state.cameraId !== props.newCameraId && props.cameras.some((c) => c.id === props.newCameraId)) {
      setState({ ...state, cameraId: props.newCameraId, place: null });
    }
  }, [props.newCameraId, props.cameras]);

  if (state.step === 'pick') {
    return (
      <div className="import-step">
        <h3>1. Pick the folder of photos</h3>
        <p className="hint">Usually the camera's SD card (its DCIM folder), or a folder you copied it to. The photos there are copied, never changed or deleted.</p>
        <div className="import-actions">
          <button
            className="primary"
            onClick={async () => {
              setError(null);
              try {
                const dir = await window.hub!.pickFolder('source');
                if (!dir) return;
                const files = await window.hub!.listPhotos(dir);
                if (files.length === 0) return setError('No photos (JPG) found in that folder or its subfolders.');
                setState({ step: 'camera', source: dir, files, cameraId: null, newName: '', place: null });
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Choose folder…
          </button>
          <button onClick={() => setState(null)}>Cancel</button>
        </div>
        {error && <p className="error-text">{error}</p>}
      </div>
    );
  }

  if (state.step === 'camera') {
    const chosen = props.cameras.find((c) => c.id === state.cameraId) ?? null;
    const where = state.place ?? (chosen ? cameraPlace(props.places, chosen) : null);
    const startSort = async (cameraId: string) => {
      const camera = props.cameras.find((c) => c.id === cameraId)!;
      const place = state.place ?? cameraPlace(props.places, camera);
      cancel.current = false;
      const batchId = crypto.randomUUID();
      let progress: ImportProgress = { done: 0, total: state.files.length, imported: 0, skipped: 0, failed: 0 };
      setState({ step: 'sorting', source: state.source, files: state.files, cameraId, progress });
      const records = await importPhotos({
        source: state.source,
        files: state.files,
        camera,
        folder: placeFolder(props.places, place, camera),
        place,
        existing: props.photos,
        batchId,
        newRecord: props.newRecord,
        cancelled: () => cancel.current,
        onProgress: (p) => {
          progress = p;
          setState({ step: 'sorting', source: state.source, files: state.files, cameraId, progress: p });
        },
      });
      props.onImported(records, cameraId);
      setState({ step: 'done', cameraId, place, progress });
    };
    return (
      <div className="import-step">
        <h3>2. Which camera are these from?</h3>
        <p className="hint">
          Found <strong>{state.files.length}</strong> photo{state.files.length === 1 ? '' : 's'} in <code>{state.source}</code>.
        </p>
        <ul className="camera-pick">
          {props.cameras.map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="radio" name="camera" checked={state.cameraId === c.id} onChange={() => setState({ ...state, cameraId: c.id, place: null })} />
                <span>{c.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="new-camera">
          <span>New camera?</span>
          <input type="text" placeholder="Name it, e.g. Creek Crossing" value={state.newName} onChange={(e) => setState({ ...state, newName: e.target.value })} />
          <button disabled={!state.newName.trim()} onClick={() => props.onPinNewCamera(state.newName.trim())}>
            Pin it on the map
          </button>
        </div>
        {where && (
          <div className="import-place">
            <h3>Where were they taken?</h3>
            <p className="hint">Photos are filed by place first, then camera. This is where the camera is on the map; change it if these came from somewhere else.</p>
            <PlaceSelect place={where} choices={props.choices} onChange={(place) => setState({ ...state, place })} />
          </div>
        )}
        <div className="import-actions">
          <button className="primary" disabled={!state.cameraId} onClick={() => state.cameraId && void startSort(state.cameraId)}>
            3. Start sort
          </button>
          <button onClick={() => setState(null)}>Cancel</button>
        </div>
      </div>
    );
  }

  if (state.step === 'sorting') {
    const p = state.progress;
    return (
      <div className="import-step">
        <h3>Sorting photos…</h3>
        <div className="import-bar">
          <span style={{ width: `${(p.done / Math.max(1, p.total)) * 100}%` }} />
        </div>
        <p className="hint">
          {p.done} of {p.total} · {p.imported} filed · {p.skipped} already in the library{p.failed ? ` · ${p.failed} couldn't be read` : ''}
        </p>
        <button onClick={() => (cancel.current = true)}>Stop</button>
      </div>
    );
  }

  const p = state.progress;
  const name = props.cameras.find((c) => c.id === state.cameraId)?.name ?? 'the camera';
  return (
    <div className="import-step">
      <h3>
        <Icon name="check" size={20} /> Done
      </h3>
      <p>
        Filed <strong>{p.imported}</strong> photo{p.imported === 1 ? '' : 's'} under {placeLabel(props.places, state.place)} › {name}, each stamped with the camera's location.
        {p.skipped ? ` Skipped ${p.skipped} already in the library.` : ''}
        {p.failed ? ` ${p.failed} couldn't be read.` : ''}
      </p>
      <div className="import-actions">
        <button className="primary" onClick={() => setState(null)}>
          Review them
        </button>
        <button onClick={() => setState({ step: 'pick' })}>Import another card</button>
      </div>
    </div>
  );
}

function countText(c: Counts): string {
  return c.total ? `${c.total}${c.fresh ? ` · ${c.fresh} new` : ''}` : 'no photos';
}

function PlaceRow(props: {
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
function PlaceGroup(props: {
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

// Filters over the photo grid: when, time of day, and what's in the photo.
function PhotoFilterBar({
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

function PlaceSelect({ place, choices, onChange }: { place: PhotoPlace; choices: { place: PhotoPlace; label: string }[]; onChange(place: PhotoPlace): void }) {
  const value = placeValue(place);
  const known = choices.some((c) => placeValue(c.place) === value);
  return (
    <select className="place-select" value={value} onChange={(e) => onChange(parsePlaceValue(e.target.value))}>
      {!known && <option value={value}>(a place that was removed)</option>}
      {choices.map((c) => (
        <option key={placeValue(c.place)} value={placeValue(c.place)}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

// Where a photo was taken, with a way to set the same for the rest of its import.
function PlacePicker(props: {
  photo: CameraPhoto;
  place: PhotoPlace;
  choices: { place: PhotoPlace; label: string }[];
  others: CameraPhoto[];
  onChange(photos: CameraPhoto[], place: PhotoPlace): void;
}) {
  return (
    <div className="photo-place">
      <span className="hint">Where it was taken</span>
      <PlaceSelect place={props.place} choices={props.choices} onChange={(place) => props.onChange([props.photo], place)} />
      {props.others.length > 0 && (
        <button className="link-button" onClick={() => props.onChange(props.others, props.place)}>
          Same for the other {props.others.length} from this import
        </button>
      )}
    </div>
  );
}

function tallySummary(tally: PhotoTally[]): string {
  return tally
    .filter((t) => t.count > 0)
    .map((t) => `${t.count} ${t.count === 1 ? DEER_KINDS[t.kind].label.toLowerCase() : DEER_KINDS[t.kind].plural}${t.buckName ? ` (${t.buckName})` : ''}`)
    .join(', ');
}

