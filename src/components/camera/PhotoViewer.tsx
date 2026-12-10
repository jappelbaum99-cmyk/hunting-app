import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { Icon } from '@/components/Icon';
import { ANIMAL_SCORE, EMPTY_BELOW, photoUrl } from '@/lib/photos';
import { DEER_KINDS } from '@/lib/reports';
import type { CameraPhoto, DeerKind, PhotoTally } from '@/types/models';
import { NEW_BUCK } from '@/components/camera/cameraText';

// Custom tag: how many of each kind, typed in. Named bucks already tagged stay.
export function CustomTally({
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
      data-own-escape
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

export const MAX_ZOOM = 8;

// The photo as large as the window allows, with MegaDetector's boxes on it
// (unless turned off). Scroll to zoom in where the pointer is, drag to move
// around, double-click to zoom in there or back out.
const BROKEN_TEXT: Record<'missing' | 'empty' | 'damaged' | 'unknown', string> = {
  missing: "This photo's file isn't in the photo library where the hub expects it. It may have been moved or renamed outside the hub.",
  empty: 'This photo file is empty (0 bytes). The copy from the card may not have finished; import that card again to get it back.',
  damaged: "This photo file is there but can't be read as a picture. It may have been damaged on the camera's card.",
  unknown: "This photo couldn't be shown.",
};

export function PhotoFrame({ photo, alt, showBoxes, onFindMissing }: { photo: CameraPhoto; alt: string; showBoxes: boolean; onFindMissing?(): void }) {
  const [ratio, setRatio] = useState(16 / 9);
  // Why the picture didn't load, once it fails.
  const [broken, setBroken] = useState<keyof typeof BROKEN_TEXT | null>(null);
  const failed = () => {
    setBroken('unknown');
    void window.hub
      ?.checkLibraryPhoto(photo.file)
      .then((why) => setBroken(why === 'ok' ? 'unknown' : why))
      .catch(() => undefined);
  };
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
        <img src={photoUrl(photo.file)} alt={alt} draggable={false} onError={failed} onLoad={(e) => e.currentTarget.naturalHeight > 0 && setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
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
        {broken && (
          <div className="photo-broken" role="alert">
            <Icon name="camera" size={28} />
            <p>{BROKEN_TEXT[broken]}</p>
            <code>{photo.file}</code>
            {broken === 'missing' && onFindMissing && (
              <button className="primary" onClick={onFindMissing}>
                Find missing photos
              </button>
            )}
          </div>
        )}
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
export function clampZoom(z: { scale: number; x: number; y: number }, width: number, height: number) {
  return {
    scale: z.scale,
    x: Math.min(0, Math.max(width - width * z.scale, z.x)),
    y: Math.min(0, Math.max(height - height * z.scale, z.y)),
  };
}
