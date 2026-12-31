import { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/Icon';
import { cameraPlace, cameraPlaceAt, placeFolder, placeLabel, type Places } from '@/lib/photoPlaces';
import { importPhotos, type ImportFile, type ImportProgress } from '@/lib/photos';
import type { CameraPhoto, MapMarker, PhotoPlace } from '@/types/models';
import { PlaceSelect } from '@/components/camera/PlacePicker';

export function CameraHeader({ onClose }: { onClose(): void }) {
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
export function LibrarySetup({ onSetLibrary, onClose }: { onSetLibrary(dir: string): void; onClose(): void }) {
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

export type ImportState =
  | { step: 'pick' }
  // place: where to file them; null means where the camera is.
  | { step: 'camera'; source: string; files: ImportFile[]; cameraId: string | null; newName: string; place: PhotoPlace | null }
  | { step: 'sorting'; source: string; files: ImportFile[]; cameraId: string; progress: ImportProgress }
  | { step: 'done'; cameraId: string; place: PhotoPlace; progress: ImportProgress };

// Import: pick the card's folder, say which camera, then sort.
export function ImportFlow(props: {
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

  // Cards plugged in, looked for every few seconds while picking, so one
  // put in after opening this shows up.
  const [cards, setCards] = useState<{ dir: string; name: string }[]>([]);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (state.step !== 'pick') return;
    let stopped = false;
    const look = () =>
      window.hub
        ?.findPhotoCards()
        .then((found) => !stopped && setCards(found))
        .catch(() => undefined);
    void look();
    const timer = setInterval(() => void look(), 4000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [state.step]);

  // On to step 2 with the photos in a folder (or the ones picked).
  const open = async (get: () => Promise<{ dir: string; files: ImportFile[] } | null>) => {
    setError(null);
    setReading(true);
    try {
      const from = await get();
      if (!from) return;
      if (from.files.length === 0) return setError(`No photos (JPG) found in ${from.dir} or its subfolders.`);
      setState({ step: 'camera', source: from.dir, files: from.files, cameraId: null, newName: '', place: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  };

  if (state.step === 'pick') {
    return (
      <div className="import-step">
        <h3>1. Where are the photos?</h3>
        <p className="hint">The photos are copied into the hub. The ones on the card are never changed or deleted.</p>
        {cards.length > 0 ? (
          <div className="import-cards">
            {cards.map((card) => (
              <button key={card.dir} className="primary" disabled={reading} onClick={() => void open(async () => ({ dir: card.dir, files: await window.hub!.listPhotos(card.dir) }))}>
                <Icon name="camera" size={18} /> Use the card in drive {card.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="hint">Put the camera&apos;s SD card in and it shows up here on its own. Or pick the photos yourself:</p>
        )}
        <div className="import-actions">
          <button disabled={reading} onClick={() => void open(() => window.hub!.pickPhotos())}>
            Choose photos…
          </button>
          <button
            disabled={reading}
            onClick={() =>
              void open(async () => {
                const dir = await window.hub!.pickFolder('source');
                return dir ? { dir, files: await window.hub!.listPhotos(dir) } : null;
              })
            }
          >
            Choose a whole folder…
          </button>
          <button onClick={() => setState(null)}>Cancel</button>
        </div>
        {reading && <p className="hint">Looking for photos…</p>}
        <p className="hint">
          With <strong>Choose a whole folder</strong>, Windows doesn&apos;t show the pictures and may say nothing matches. That&apos;s normal: click{' '}
          <strong>Select Folder</strong> and the hub finds them.
        </p>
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
      // Without a place picked by hand, each photo goes where the camera was when it was taken
      // (a card pulled after a move holds photos from both spots).
      props.onImported(state.place ? records : records.map((r) => ({ ...r, place: cameraPlaceAt(props.places, camera, Date.parse(r.takenAt)) })), cameraId);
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
