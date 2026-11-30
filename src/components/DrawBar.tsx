import { COMBINE_DISTANCES_FT, DEFAULT_COMBINE_FT } from '@/lib/combineTrails';
import { acresOf, formatAcres, pointsToPolygon } from '@/lib/geo';
import { formatDistance, lineLengthM } from '@/lib/trails';
import type { Position } from 'geojson';
import { useState, Fragment } from 'react';

interface DrawBarProps {
  kind: 'draw' | 'place';
  title: string;
  points: Position[];
  onUndo(): void;
  onCancel(): void;
  onFinish(): void;
  // 2 for a line (trail), 3 for a closed shape.
  minPoints?: number;
  // Set when the shape sticks out past the property line: finish cut to it.
  onFitFinish?(): void;
}

export function DrawBar({ kind, title, points, onUndo, onCancel, onFinish, minPoints = 3, onFitFinish }: DrawBarProps) {
  const line = minPoints === 2;
  if (kind === 'place') {
    return (
      <div className="draw-bar">
        <span>
          Click the map to place the <strong>{title}</strong>.
        </span>
        <button onClick={onCancel}>Cancel</button>
      </div>
    );
  }

  const canFinish = points.length >= minPoints;
  return (
    <div className="draw-bar">
      <span>
        Drawing <strong>{title}</strong>: {line ? 'click along it.' : 'click each corner.'}
        {canFinish && <> · {line ? formatDistance(lineLengthM(points)) : formatAcres(acresOf(pointsToPolygon(points)))}</>}
      </span>
      <button onClick={onUndo} disabled={points.length === 0} title="Backspace">
        Undo
      </button>
      <button onClick={onCancel} title="Esc">
        Cancel
      </button>
      {onFitFinish && canFinish && (
        <button className="primary" onClick={onFitFinish} title="Cut off what sticks out past the property line, then finish">
          Fit to property line
        </button>
      )}
      <button className={onFitFinish && canFinish ? undefined : 'primary'} onClick={onFinish} disabled={!canFinish} title="Enter">
        Done
      </button>
    </div>
  );
}

// Everything for changing a saved line, in one menu.
export function LineEditBar(props: {
  title: string;
  parts: Position[][];
  canUndo: boolean;
  onUndo(): void;
  onCancel(): void;
  onDone(): void;
  onPick(action: 'split' | 'join' | 'trim'): void;
  onCombine(feet: number): void;
}) {
  const [feet, setFeet] = useState(DEFAULT_COMBINE_FT);
  return (
    <div className="draw-bar line-edit">
      <div className="line-edit-title">
        Editing <strong>{props.title}</strong> · {formatDistance(props.parts.reduce((total, part) => total + lineLengthM(part), 0))}: drag corners, click + to add one, right-click a corner to remove it, or click another line to join it.
      </div>
      <div className="line-edit-tools">
        <button onClick={() => props.onPick('split')} title="Cut this line in two where you click">
          Split
        </button>
        <button onClick={() => props.onPick('join')} title="Click another line, then press Join. They become one line with this line's name and look, even if they meet at a T.">
          Join
        </button>
        <button onClick={() => props.onPick('trim')} title="Remove the stretch between two spots you click">
          Delete part
        </button>
        <span className="line-edit-divider" />
        <select value={feet} onChange={(e) => setFeet(Number(e.target.value))} aria-label="How close counts">
          {COMBINE_DISTANCES_FT.map((ft) => (
            <option key={ft} value={ft}>
              Within {ft} ft
            </option>
          ))}
        </select>
        <button onClick={() => props.onCombine(feet)} title="Keeps this line, removes where it doubles back on itself, and folds in overlapping lines of the same type. Parts that carry on past its ends make it longer, and turn-offs stay as branches.">
          Combine
        </button>
        <span className="line-edit-divider" />
        <button onClick={props.onUndo} disabled={!props.canUndo} title="Ctrl+Z">
          Undo
        </button>
        <button onClick={props.onCancel} title="Esc">
          Cancel
        </button>
        <button className="primary" onClick={props.onDone} title="Enter">
          Done
        </button>
      </div>
    </div>
  );
}

// Shown while reshaping a saved shape.
const LINE_UP_TIP_KEY = 'hunting-hub-tip-line-up';

export function EditBar(props: {
  title: string;
  rings: Position[][];
  // Trails near the shape, to make its edge follow (the trail becomes the border).
  trails?: { id: string; name: string; group?: string }[];
  onFollowTrail?(id: string | 'all'): void;
  // Areas and sections: whether corners shared with neighbors move with them.
  linkCorners?: boolean;
  onLinkCorners?(on: boolean): void;
  canUndo: boolean;
  onUndo(): void;
  onCancel(): void;
  onDone(): void;
}) {
  const size = formatAcres(props.rings.reduce((t, ring) => t + (ring.length >= 3 ? acresOf(pointsToPolygon(ring)) : 0), 0));
  const [tip, setTip] = useState(() => localStorage.getItem(LINE_UP_TIP_KEY) !== 'seen');
  return (
    <div className="draw-bar">
      {tip && (
        <div className="edit-tip" role="note">
          <strong>Line up an edge:</strong> click two corners, then click the neighbor (an area, section, property line or trail). That stretch snaps onto it.
          {props.linkCorners !== undefined && ' Corners with a ring are shared with a neighbor and move with it.'}
          <button
            className="link-button"
            onClick={() => {
              setTip(false);
              try {
                localStorage.setItem(LINE_UP_TIP_KEY, 'seen');
              } catch {
                // Only a convenience.
              }
            }}
          >
            Got it
          </button>
        </div>
      )}
      <span>
        Editing <strong>{props.title}</strong>: drag corners, click + to add one, right-click to remove; click two corners, then a neighbor, to line them up. · {size}
      </span>
      {props.linkCorners !== undefined && props.onLinkCorners && (
        <label className="check link-corners" title="Corners shared with a neighboring area or section (drawn with a ring) move on the neighbor too">
          <input type="checkbox" checked={props.linkCorners} onChange={(e) => props.onLinkCorners!(e.target.checked)} />
          <span>Move shared corners with neighbors</span>
        </label>
      )}
      {props.trails && props.trails.length > 0 && props.onFollowTrail && (
        <select
          className="follow-trail"
          value=""
          onChange={(e) => e.target.value && props.onFollowTrail!(e.target.value)}
          aria-label="Line this edge up with a neighbor, the property line or a trail"
          title="Line this edge up with a neighboring area or section, the property line, or a trail"
        >
          <option value="">Line up with…</option>
          {[...new Set(props.trails.map((t) => t.group ?? ''))].map((group) => {
            const items = props.trails!.filter((t) => (t.group ?? '') === group);
            const trailsHere = items.filter((t) => t.id !== 'fit');
            const options = (
              <>
                {items.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
                {trailsHere.length > 1 && trailsHere.length === items.length && <option value="all">All trails nearby</option>}
              </>
            );
            return group ? (
              <optgroup key={group} label={group}>
                {options}
              </optgroup>
            ) : (
              <Fragment key="none">{options}</Fragment>
            );
          })}
        </select>
      )}
      <button onClick={props.onUndo} disabled={!props.canUndo} title="Ctrl+Z">
        Undo
      </button>
      <button onClick={props.onCancel} title="Esc">
        Cancel
      </button>
      <button className="primary" onClick={props.onDone} title="Enter">
        Done
      </button>
    </div>
  );
}
