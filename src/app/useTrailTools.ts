import type { Position } from 'geojson';
import { useState, type Dispatch, type SetStateAction } from 'react';

import type { TrailPickAction, Mode } from '@/app/mode';
import { newRecordFields, useHubData } from '@/data/HubDataProvider';
import { combineLines, cutParts, feetToMeters, joinParts, nearestLine, overlaps, removeFromParts } from '@/lib/combineTrails';
import { propertyContaining } from '@/lib/geo';
import { formatDistance, lineLengthM, trailParts, withParts } from '@/lib/trails';
import type { MapTrail, Selection } from '@/types/models';

// How close a click has to be to count as on a trail, in meters.
const TRAIL_PICK_M = 60;

interface TrailToolsInput {
  hub: ReturnType<typeof useHubData>;
  mode: Mode;
  setMode: Dispatch<SetStateAction<Mode>>;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  draftPoints: Position[];
  setDraftPoints: Dispatch<SetStateAction<Position[]>>;
  editRings: Position[][] | null;
  setEditRings: Dispatch<SetStateAction<Position[][] | null>>;
  editHistory: Position[][][];
  setEditHistory: Dispatch<SetStateAction<Position[][][]>>;
  cancelMode(): void;
  editLine(id: string, parts: Position[][]): void;
  undoEdit(): void;
}

// The trail tools used while editing a line: combine overlapping lines, split,
// join and delete part, each undone by Undo.
export function useTrailTools(input: TrailToolsInput) {
  const { hub, mode, setMode, setSelection, setNotice, draftPoints, setDraftPoints, editRings, setEditRings, editHistory, setEditHistory, cancelMode, editLine, undoEdit } = input;
  // What the last Combine changed, so it can be undone.
  const [lastCombine, setLastCombine] = useState<{ trailId: string; before: MapTrail[]; createdIds: string[] } | null>(null);

  // Folds overlapping lines of the same type into this one.
  const combineTrails = (record: MapTrail, feet: number) => {
    const distance = feetToMeters(feet);
    // The record may hold corners just dragged, newer than the saved copy.
    const sameKind = hub.trails.filter((t) => t.kind === record.kind).map((t) => (t.id === record.id ? record : t));
    // Each branch goes in as a line of its own, and what's left is put back together.
    const partId = (trailId: string, index: number) => (index === 0 ? trailId : `${trailId}#${index}`);
    const result = combineLines(sameKind.flatMap((t) => trailParts(t).map((points, i) => ({ id: partId(t.id, i), points }))), record.id, distance);
    if (result.removed.length === 0 && result.changed.size === 0 && result.branches.length === 0) {
      const otherTypes = hub.trails.filter((t) => t.kind !== record.kind && overlaps(record.line.coordinates, t.line.coordinates, distance));
      setNotice(
        otherTypes.length > 0
          ? `${otherTypes.map((t) => t.name).join(', ')} overlap${otherTypes.length === 1 ? 's' : ''} this line but ${otherTypes.length === 1 ? 'is' : 'are'} a different type. Set the same type to combine them.`
          : `No other lines of this type run within ${feet} ft of this one.`,
      );
      editLine(record.id, trailParts(record));
      return;
    }
    const removed = new Set(result.removed);
    const before: MapTrail[] = [];
    let count = 0;
    let ownParts = trailParts(record);
    for (const trail of sameKind) {
      const ids = trailParts(trail).map((_, i) => partId(trail.id, i));
      const own = trail.id === record.id;
      if (!own && !ids.some((id) => removed.has(id) || result.changed.has(id))) continue;
      before.push(trail);
      const parts = trailParts(trail).flatMap((part, i) => (removed.has(ids[i]) ? [] : [result.changed.get(ids[i]) ?? part]));
      if (own) ownParts = [...parts, ...result.branches.map((branch) => branch.points)];
      else if (parts.length > 0) hub.saveTrail(withParts(trail, parts));
      else {
        hub.deleteTrail(trail.id);
        count++;
      }
    }
    hub.saveTrail(withParts(record, ownParts));
    setLastCombine({ trailId: record.id, before, createdIds: [] });
    const branches = result.branches.length ? ` ${result.branches.length} turn-off${result.branches.length === 1 ? '' : 's'} kept on it as ${result.branches.length === 1 ? 'a branch' : 'branches'}.` : '';
    const shorter = count === 0 ? ` It's now ${formatDistance(ownParts.reduce((total, part) => total + lineLengthM(part), 0))}.` : '';
    setNotice(`${count ? `Combined ${count} line${count === 1 ? '' : 's'} into ${record.name}.` : `Removed where ${record.name} doubled back on itself.`}${shorter}${branches}`);
    editLine(record.id, ownParts);
  };

  // A click on the map while splitting a trail or picking one to join it to.
  const pickOnTrail = (id: string, action: TrailPickAction, position: Position) => {
    const record = hub.trails.find((t) => t.id === id);
    if (!record) return cancelMode();
    const onThisTrail = nearestLine(trailParts(record).map((points, i) => ({ id: String(i), points })), position, TRAIL_PICK_M);
    // Saves what a cut left: the first set stays this trail, any others become new ones.
    const saveCut = (groups: Position[][][]) => {
      const taken = new Set(hub.trails.map((t) => t.name));
      const created = groups.slice(1).map((parts) => {
        let n = 2;
        while (taken.has(`${record.name} ${n}`)) n++;
        taken.add(`${record.name} ${n}`);
        return withParts({ ...record, ...newRecordFields(), name: `${record.name} ${n}`, propertyId: propertyContaining(hub.properties, parts[0][0])?.id ?? record.propertyId }, parts);
      });
      setLastCombine({ trailId: record.id, before: [record], createdIds: created.map((t) => t.id) });
      hub.saveTrail(withParts(record, groups[0]));
      for (const trail of created) hub.saveTrail(trail);
      editLine(record.id, groups[0]);
      setSelection({ kind: 'trail', id: record.id });
      return created;
    };
    if (action === 'trim') {
      if (!onThisTrail) return setNotice('Click on the line.');
      if (draftPoints.length === 0) return setDraftPoints([position]);
      const groups = removeFromParts(trailParts(record), draftPoints[0], position);
      setDraftPoints([]);
      if (!groups) return setNotice('Both spots need to be on the same stretch of the line. Click the first one again.');
      if (groups.length === 0) return setNotice('That would delete the whole line. Use Delete on its panel for that.');
      const created = saveCut(groups);
      setNotice(created.length > 0 ? `Deleted that part. The rest is now ${[record, ...created].map((t) => t.name).join(' and ')}.` : `Deleted that part of ${record.name}.`);
    } else if (action === 'split') {
      if (!onThisTrail) return setNotice('Click on the line to split it there.');
      const groups = cutParts(trailParts(record), position);
      if (!groups) return setNotice("That's right at the end of the line, or it still connects another way. Click somewhere else on it.");
      const created = saveCut(groups);
      setNotice(`Split into ${[record, ...created].map((t) => t.name).join(' and ')}.`);
    } else {
      const others = hub.trails.filter((t) => t.id !== id).flatMap((t) => trailParts(t).map((points) => ({ id: t.id, points })));
      const picked = nearestLine(others, position, TRAIL_PICK_M);
      if (!picked) return setNotice('Click on the line you want to join to this one.');
      setMode({ kind: 'trailPick', action, id, otherId: picked.id });
    }
  };

  // The second click's line becomes part of this one, whichever way they meet.
  const confirmJoin = () => {
    if (mode.kind !== 'trailPick' || !mode.otherId) return;
    const record = hub.trails.find((t) => t.id === mode.id);
    const other = hub.trails.find((t) => t.id === mode.otherId);
    if (!record || !other) return cancelMode();
    const { parts, gapM } = joinParts(trailParts(record), trailParts(other));
    setLastCombine({ trailId: record.id, before: [record, other], createdIds: [] });
    const notes = [record.notes, other.notes].filter(Boolean).join('\n') || null;
    hub.saveTrail(withParts({ ...record, notes }, parts));
    hub.deleteTrail(other.id);
    setNotice(`Joined ${other.name} into ${record.name}${gapM >= 1 ? `, bridging ${formatDistance(gapM)} with a straight line` : ''}.`);
    editLine(record.id, parts);
  };

  // While editing a line, clicking another one offers to join them.
  const clickTrailWhileEditing = (ids: string[]) => {
    if (mode.kind !== 'edit' || mode.target !== 'trail') return;
    const otherId = ids.find((id) => id !== mode.id);
    if (!otherId) return;
    saveLineEdit();
    setEditRings(null);
    setEditHistory([]);
    setDraftPoints([]);
    setMode({ kind: 'trailPick', action: 'join', id: mode.id, otherId });
  };

  // Undo while editing a line: corners dragged since the last tool, then that tool.
  const undoLineEdit = () => {
    if (editHistory.length > 0) return undoEdit();
    if (!lastCombine) return;
    for (const trail of lastCombine.before) hub.saveTrail(trail);
    for (const id of lastCombine.createdIds) hub.deleteTrail(id);
    const own = lastCombine.before.find((t) => t.id === lastCombine.trailId);
    if (own) setEditRings(trailParts(own));
    setLastCombine(null);
    setNotice('Undone.');
  };

  // Dragged corners are saved before a tool runs, so the tool works on what's on screen.
  const saveLineEdit = () => {
    if (mode.kind !== 'edit' || !editRings) return null;
    const trail = hub.trails.find((t) => t.id === mode.id);
    if (!trail) return null;
    const record = withParts(trail, editRings);
    if (editHistory.length > 0) hub.saveTrail(record);
    return record;
  };

  // Leaving Split, Join or Delete part without finishing it.
  const backToLineEdit = () => {
    const trail = mode.kind === 'trailPick' ? hub.trails.find((t) => t.id === mode.id) : null;
    if (trail) editLine(trail.id, trailParts(trail));
    else cancelMode();
  };

  return { lastCombine, combineTrails, pickOnTrail, confirmJoin, clickTrailWhileEditing, undoLineEdit, saveLineEdit, backToLineEdit };
}
