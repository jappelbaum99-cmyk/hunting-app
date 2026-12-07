import { useState } from 'react';

import type { CameraPhoto, MapMarker } from '@/types/models';

// Moving photos to another camera (imported under the wrong one): all of them,
// one import (a card's worth), or the ones shown with the filters.
export function MovePhotos(props: { fromName: string; photos: CameraPhoto[]; shown: CameraPhoto[]; cameras: MapMarker[]; onMove(list: CameraPhoto[], targetId: string): void; onCancel(): void }) {
  const imports = [...new Set(props.photos.map((p) => p.batchId))]
    .map((batchId) => {
      const list = props.photos.filter((p) => p.batchId === batchId);
      const taken = list.map((p) => p.takenAt).sort();
      const imported = list.map((p) => p.createdAt).sort()[0] ?? taken[0];
      return { batchId, list, imported, first: taken[0], last: taken[taken.length - 1] };
    })
    .sort((a, b) => b.imported.localeCompare(a.imported));
  const [scope, setScope] = useState<string>(imports.length > 1 ? imports[0].batchId : 'all');
  const [target, setTarget] = useState<string>('');
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const list = scope === 'all' ? props.photos : scope === 'shown' ? props.shown : (imports.find((i) => i.batchId === scope)?.list ?? []);
  return (
    <div className="move-photos">
      <strong>Move photos from {props.fromName}</strong>
      <div className="move-photos-scope">
        <label className="check">
          <input type="radio" name="move-scope" checked={scope === 'all'} onChange={() => setScope('all')} />
          <span>All {props.photos.length.toLocaleString()} photos from this camera</span>
        </label>
        {imports.length > 1 &&
          imports.map((imp) => (
            <label key={imp.batchId} className="check">
              <input type="radio" name="move-scope" checked={scope === imp.batchId} onChange={() => setScope(imp.batchId)} />
              <span>
                The import of {day(imp.imported)}: {imp.list.length.toLocaleString()} photos taken {day(imp.first)}
                {imp.last.slice(0, 10) !== imp.first.slice(0, 10) ? ` to ${day(imp.last)}` : ''}
              </span>
            </label>
          ))}
        {props.shown.length !== props.photos.length && props.shown.length > 0 && (
          <label className="check">
            <input type="radio" name="move-scope" checked={scope === 'shown'} onChange={() => setScope('shown')} />
            <span>Just the {props.shown.length.toLocaleString()} photos shown (with the filters)</span>
          </label>
        )}
      </div>
      <label className="move-photos-target">
        <span>To camera</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Pick a camera…</option>
          {props.cameras.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">They take that camera&apos;s place (where it was when each was taken). Then use Move photos into their folders to move the files.</p>
      <div className="phone-buttons">
        <button className="primary" disabled={!target || !list.length} onClick={() => props.onMove(list, target)}>
          Move {list.length.toLocaleString()} photo{list.length === 1 ? '' : 's'}
        </button>
        <button onClick={props.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
