import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { ConfirmDelete } from '@/components/ConfirmDelete';
import { BucksView, LocationStats, PhotoActivityView } from '@/components/PhotoActivityView';
import { Icon } from '@/components/Icon';
import { cameraPlace, cameraPlaceAt, expectedPath, placeChoices, placeLabel, placeOf, propertyKey, propertyName, samePlace, spotKey, spotName, type Places } from '@/lib/photoPlaces';
import { cameraFolder, EMPTY_BELOW, findMissingPhotos, judge, kindsOf, photoUrl, sameTally, TALLY_PRESETS, tallyOf } from '@/lib/photos';
import { namedBucks, NO_FILTERS, photoPasses, type PhotoFilters } from '@/lib/photoFilters';
import type { CameraPhoto, DeerKind, MapMarker, PhotoPlace, PhotoTally } from '@/types/models';
import { CustomTally, PhotoFrame } from '@/components/camera/PhotoViewer';
import { CameraHeader, LibrarySetup, type ImportState, ImportFlow } from '@/components/camera/ImportFlow';
import { type PlaceFilter, type PropertyNode, PlaceRow, PlaceGroup } from '@/components/camera/PhotoLocationsTree';
import { MovePhotos } from '@/components/camera/MovePhotos';
import { PhotoFilterBar } from '@/components/camera/PhotoFilterBar';
import { PlacePicker } from '@/components/camera/PlacePicker';
import { tallySummary, shortDate } from '@/components/camera/cameraText';
import { useEscape } from '@/lib/useEscape';

interface CameraViewProps {
  photos: CameraPhoto[];
  cameras: MapMarker[];
  // Every camera, removed ones too (for placing and naming old photos).
  allCameras?: MapMarker[];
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

const PAGE = 96;
const BOXES_KEY = 'hunting-hub-photo-boxes';
const LAST_CUSTOM_KEY = 'hunting-hub-last-custom-tag';
const ORDER_KEY = 'hunting-hub-photo-order';
const STATS_KEY = 'hunting-hub-location-stats';
const LOCATIONS_OPEN_KEY = 'hunting-hub-photo-locations-open';
const QUICK_KINDS: { key: string; kind: DeerKind }[] = [
  { key: 'b', kind: 'buck' },
  { key: 'd', kind: 'doe' },
  { key: 'f', kind: 'fawn' },
  { key: 't', kind: 'turkey' },
];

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
  // Every camera, removed ones too, so photos from a pulled camera keep their place and name.
  const everyCamera = props.allCameras ?? props.cameras;
  const placeById = useMemo(() => new Map(props.photos.map((p) => [p.id, placeOf(p, props.places, everyCamera)])), [props.photos, props.places, everyCamera]);
  const placeFor = (photo: CameraPhoto) => placeById.get(photo.id) ?? placeOf(photo, props.places, everyCamera);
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
  const [view, setView] = useState<'photos' | 'activity' | 'bucks'>('photos');
  // Moving photos imported under the wrong camera: the camera they're coming from.
  const [movingFrom, setMovingFrom] = useState<string | null>(null);
  const activityPlaceOf = useCallback((p: CameraPhoto) => placeById.get(p.id) ?? placeOf(p, props.places, everyCamera), [placeById, props.places, everyCamera]);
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
    if (view === 'photos' && !(locationPicked && !statsHidden)) return [];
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
  // Escape closes the open photo first, then the window.
  useEscape(true, () => (selectedId ? setSelectedId(null) : props.onClose()));
  const cameraName = (id: string) => {
    const live = props.cameras.find((c) => c.id === id);
    if (live) return live.name;
    const gone = everyCamera.find((c) => c.id === id);
    return gone ? `${gone.name} (removed)` : 'Removed camera';
  };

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
    // The first tag or mark is when it was reviewed (doe-only images clear a week after).
    const reviewed = !photo.reviewedAt && (patch.status !== undefined || patch.tally !== undefined) ? { reviewedAt: new Date().toISOString() } : {};
    props.onSavePhotos([{ ...photo, ...patch, ...reviewed }]);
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
    // Saved every 50 moves, so a move that's stopped (the hub closed) still
    // leaves each record pointing at its file.
    let unsaved: CameraPhoto[] = [];
    for (const { photo, to } of moves) {
      try {
        await hub.moveLibraryPhoto(photo.file, to);
        // Pin down its place too, so moving the camera later doesn't move it again.
        const record = { ...photo, file: to, place: placeFor(photo) };
        moved.push(record);
        unsaved.push(record);
      } catch {
        // Leave it where it is; it'll be tried again next time.
      }
      if (unsaved.length >= 50) {
        props.onSavePhotos(unsaved);
        unsaved = [];
        setBusy(`Moving photos… ${moved.length} of ${moves.length}`);
      }
    }
    if (unsaved.length) props.onSavePhotos(unsaved);
    setBusy(moved.length === moves.length ? null : `Moved ${moved.length} of ${moves.length}. The rest are open elsewhere or missing.`);
  };
  // Photos whose record points where there's no file: looks through the
  // library for each one by name and points the record at it.
  const [found, setFound] = useState<string | null>(null);
  const findMissing = async () => {
    const hub = window.hub;
    if (!hub) return;
    setFound(null);
    setBusy('Looking for missing photos…');
    try {
      const files = await hub.listLibraryPhotos();
      const onDisk = new Set(files);
      const missing = props.photos.filter((p) => !p.deletedAt && !onDisk.has(p.file)).length;
      const folderOf = (id: string) => {
        const camera = everyCamera.find((c) => c.id === id);
        return camera ? cameraFolder(camera) : null;
      };
      const fixed = findMissingPhotos(props.photos, files, folderOf);
      if (fixed.length) props.onSavePhotos(fixed);
      const left = missing - fixed.length;
      setBusy(null);
      setFound(
        missing === 0
          ? 'Every photo is where the hub expects it.'
          : `Found ${fixed.length} of ${missing} missing photo${missing === 1 ? '' : 's'}.${left ? ` ${left} aren't in the photo library; import their card again to get them back.` : ''}`,
      );
    } catch (error) {
      setBusy(null);
      setFound(error instanceof Error ? error.message : String(error));
    }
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
          {window.hub && props.photos.length > 0 && (
            <button className="link-button camera-find-missing" onClick={() => void findMissing()} disabled={!!busy}>
              Find missing photos
            </button>
          )}
          {found && <p className="hint">{found}</p>}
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
                  <button className={view === 'bucks' ? 'active' : ''} aria-pressed={view === 'bucks'} onClick={() => setView('bucks')} title="Bucks: when, where and how often, in general and each named buck">
                    Bucks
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
                  {view !== 'photos' ? activityPhotos.length : shown.length} photo{(view !== 'photos' ? activityPhotos.length : shown.length) === 1 ? '' : 's'}
                  {filter.cameraId && (
                    <>
                      {' '}
                      ·{' '}
                      <button className="link-button" onClick={() => props.onShowCamera(filter.cameraId!)}>
                        show camera on map
                      </button>
                      {' · '}
                      <button className="link-button" onClick={() => setMovingFrom(movingFrom ? null : filter.cameraId!)}>
                        move photos to another camera
                      </button>
                    </>
                  )}
                </span>
              </div>
              {movingFrom && filter.cameraId === movingFrom && (
                <MovePhotos
                  fromName={cameraName(movingFrom)}
                  photos={props.photos.filter((p) => p.cameraId === movingFrom)}
                  shown={shown}
                  cameras={props.cameras.filter((c) => c.id !== movingFrom)}
                  onMove={(list, targetId) => {
                    const target = props.cameras.find((c) => c.id === targetId);
                    if (!target || !list.length) return;
                    // The photos take the new camera, and its place at the time each was taken.
                    props.onSavePhotos(list.map((p) => ({ ...p, cameraId: targetId, place: cameraPlaceAt(props.places, target, Date.parse(p.takenAt)) })));
                    setMovingFrom(null);
                    setFilter({ cameraId: targetId });
                  }}
                  onCancel={() => setMovingFrom(null)}
                />
              )}
              {view === 'bucks' && (
                <BucksView
                  photos={activityPhotos}
                  placeOf={activityPlaceOf}
                  spotOf={activitySpotOf}
                  placeLabel={(place) => placeLabel(props.places, place)}
                  photoUrl={(p) => photoUrl(p.file, true)}
                  onPickBuck={(name) => {
                    setPhotoFilters({ ...photoFilters, buckName: name });
                    setStatus('all');
                    setView('photos');
                  }}
                />
              )}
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
              {view !== 'photos' ? null : shown.length === 0 ? (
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
                      {p.imageCleared ? (
                        <span className="photo-cleared">Image cleared, tags kept</span>
                      ) : (
                        <img src={photoUrl(p.file, true)} alt="" loading="lazy" decoding="async" />
                      )}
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
              {selected.imageCleared ? (
                <div className="viewer-stage">
                  <p className="photo-cleared big">
                    The image was cleared {new Date(selected.imageCleared).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} (doe-only, a week after review). What was tagged is kept.
                  </p>
                </div>
              ) : (
                <PhotoFrame key={selected.id} photo={selected} alt={`Photo from ${cameraName(selected.cameraId)}`} showBoxes={boxesOn} onFindMissing={() => void findMissing()} />
              )}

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
                        <label className="check keep-photo" title="Never clear this photo's image, even if it's doe-only">
                          <input type="checkbox" checked={!!selected.keep} onChange={(e) => update(selected, { keep: e.target.checked })} />
                          <span>Keep this photo</span>
                        </label>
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
