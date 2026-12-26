import type { Position } from 'geojson';
import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

import booleanIntersects from '@turf/boolean-intersects';
import { newRecordFields, useHubData } from '@/data/HubDataProvider';
import { pointsToPolygon, propertyContaining } from '@/lib/geo';
import { TRAIL_KINDS, trailParts, withParts } from '@/lib/trails';
import { edgesFacing, followDrawn, followReshaped, followTrail, MATCH_REACH_M, matchStretch, ringsOf as ringsOfShapes, TRAIL_FOLLOW_DISTANCE_M } from '@/lib/snap';
import { cutOut, fitInside, sticksOut } from '@/lib/fitInside';
import { areaTypeInfo } from '@/lib/styles';
import type { AreaGeometry, MapArea, MapTrail, Section, Selection } from '@/types/models';
import { nextName, ringsOf, withRings, type EditTarget, type Mode } from '@/app/mode';

interface ShapeEditingInput {
  hub: ReturnType<typeof useHubData>;
  mode: Mode;
  setMode: Dispatch<SetStateAction<Mode>>;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
}

// Drawing new shapes and reshaping saved ones: the draft corners, the corners
// being reshaped with their Undo history, lining up a stretch with a neighbor,
// following trails, fitting to the property line and shared corners.
export function useShapeEditing({ hub, mode, setMode, setSelection, setNotice }: ShapeEditingInput) {
  const [draftPoints, setDraftPoints] = useState<Position[]>([]);
  // While reshaping: the corners as they are now, and earlier versions for Undo.
  const [editRings, setEditRings] = useState<Position[][] | null>(null);
  // Edit shape › Match part of the edge: picking the stretch's first and last corners.
  // Corners picked on the map: one, then two; then a click on a neighbor lines the stretch up with it.
  const [stretch, setStretch] = useState<{ ring: number; picks: number[] } | null>(null);
  // Corners dragged this edit (from where to where), to move the same corner on
  // neighbors that share it; and whether shared corners move together.
  const [cornerMoves, setCornerMoves] = useState<{ from: Position; to: Position }[]>([]);
  const [linkCorners, setLinkCorners] = useState(true);
  // The areas as they were before the last "cut out of the areas around it", for Undo.
  const [lastCut, setLastCut] = useState<{ areaId: string; before: MapArea[] } | null>(null);
  const [editHistory, setEditHistory] = useState<Position[][][]>([]);

  const cancelMode = useCallback(() => {
    setMode({ kind: 'browse' });
    setDraftPoints([]);
    setEditRings(null);
    setEditHistory([]);
  }, []);

  // Linked corners: a corner of another area or section sitting on the same spot
  // (within about 10 cm) as one of this shape's corners.
  const SHARED_DEG = 1e-6;
  const samePoint = (a: Position, b: Position) => Math.abs(a[0] - b[0]) < SHARED_DEG && Math.abs(a[1] - b[1]) < SHARED_DEG;
  const neighborShapes = (target: EditTarget, id: string) => [
    ...hub.areas.filter((a) => !(target === 'area' && a.id === id)).map((a) => ({ kind: 'area' as const, record: a, geometry: a.geometry })),
    ...hub.sections.filter((x) => !(target === 'section' && x.id === id)).map((x) => ({ kind: 'section' as const, record: x, geometry: x.geometry })),
  ];
  const linkedCorners = (target: EditTarget, id: string, rings: Position[][]): string[] => {
    if (!linkCorners || (target !== 'area' && target !== 'section')) return [];
    const others = neighborShapes(target, id).flatMap((n) => ringsOfShapes([n.geometry]).flat());
    const keys: string[] = [];
    rings.forEach((ring, r) => ring.forEach((p, i) => others.some((q) => samePoint(p, q)) && keys.push(`${r}-${i}`)));
    return keys;
  };
  // On Done: each corner dragged away from a spot it shared moves on the
  // neighbors too (unless unlinked, or the drag was undone). Returns their names.
  const moveSharedCorners = (target: EditTarget, id: string, rings: Position[][]): string[] => {
    if (!linkCorners) return [];
    const final = rings.flat();
    const moves = cornerMoves.filter((m) => final.some((p) => samePoint(p, m.to)) && !final.some((p) => samePoint(p, m.from)));
    if (!moves.length) return [];
    const names: string[] = [];
    for (const n of neighborShapes(target, id)) {
      let changed = false;
      const shift = (p: Position): Position => {
        const m = moves.find((x) => samePoint(p, x.from));
        if (!m) return p;
        changed = true;
        return [m.to[0], m.to[1]];
      };
      const geometry: AreaGeometry =
        n.geometry.type === 'Polygon'
          ? { type: 'Polygon', coordinates: n.geometry.coordinates.map((ring) => ring.map(shift)) }
          : { type: 'MultiPolygon', coordinates: n.geometry.coordinates.map((poly) => poly.map((ring) => ring.map(shift))) };
      if (!changed) continue;
      if (n.kind === 'area') hub.saveArea({ ...n.record, geometry } as MapArea);
      else hub.saveSection({ ...n.record, geometry } as Section);
      names.push(n.record.name || (n.kind === 'area' ? 'an area' : 'a section'));
    }
    return names;
  };
  const cornerMoved = (from: Position, to: Position) =>
    setCornerMoves((moves) => {
      // A corner dragged again keeps where it started.
      const earlier = moves.find((m) => samePoint(m.to, from));
      return earlier ? moves.map((m) => (m === earlier ? { from: m.from, to } : m)) : [...moves, { from, to }];
    });

  // Reshape a saved shape: its corners get handles until Done or Cancel.
  const startEdit = (target: EditTarget, id: string) => {
    const shape =
      target === 'property'
        ? hub.properties.find((p) => p.id === id)?.boundary
        : target === 'section'
          ? hub.sections.find((s) => s.id === id)?.geometry
          : target === 'area'
            ? hub.areas.find((a) => a.id === id)?.geometry
            : null;
    const trail = target === 'trail' ? hub.trails.find((t) => t.id === id) : null;
    const rings = shape ? ringsOf(shape) : trail ? trailParts(trail) : null;
    if (!rings) return;
    setDraftPoints([]);
    setEditRings(rings);
    setEditHistory([]);
    setStretch(null);
    setCornerMoves([]);
    // Linked again for each new edit, so it isn't left off by accident.
    setLinkCorners(true);
    setMode({ kind: 'edit', target, id });
  };

  // Back to editing a line after a tool changed it, before the saved copy has updated.
  const editLine = (id: string, parts: Position[][]) => {
    setDraftPoints([]);
    setEditRings(parts);
    setEditHistory([]);
    setMode({ kind: 'edit', target: 'trail', id });
  };

  const finishEdit = useCallback(() => {
    if (mode.kind !== 'edit' || !editRings) return;
    if (mode.target === 'property') {
      const p = hub.properties.find((r) => r.id === mode.id);
      if (p) hub.saveProperty({ ...p, boundary: withRings(p.boundary, editRings) });
    } else if (mode.target === 'section') {
      const s = hub.sections.find((r) => r.id === mode.id);
      if (s) {
        // Edges with both ends on the property line follow its bends; other corners stay where they were put.
        const lines = ringsOfShapes(hub.properties.map((p) => p.boundary));
        const followed = hub.settings.snapping.enabled
          ? editRings.map((ring) => {
              const closed = [...ring, ring[0]];
              const result = followReshaped(closed, lines);
              return result === closed ? ring : result.slice(0, -1);
            })
          : editRings;
        hub.saveSection({ ...s, geometry: withRings(s.geometry, followed) });
        if (followed.some((ring, i) => ring !== editRings[i])) setNotice(`${s.name} now follows the property line's bends where its corners sit on it.`);
      }
    }
    // Shared corners: the same corner on neighboring areas and sections moves too.
    const linkedNames = mode.target === 'area' || mode.target === 'section' ? moveSharedCorners(mode.target, mode.id, editRings) : [];
    if (mode.target === 'property' || mode.target === 'section') {
      // Saved above.
    } else if (mode.target === 'area') {
      const a = hub.areas.find((r) => r.id === mode.id);
      if (a) {
        // Edges with both ends on the property line follow its bends, as with sections.
        const lines = ringsOfShapes(hub.properties.map((p) => p.boundary));
        const followed = hub.settings.snapping.enabled
          ? editRings.map((ring) => {
              const closed = [...ring, ring[0]];
              const result = followReshaped(closed, lines);
              return result === closed ? ring : result.slice(0, -1);
            })
          : editRings;
        hub.saveArea({ ...a, geometry: withRings(a.geometry, followed) });
        if (followed.some((ring, i) => ring !== editRings[i])) setNotice(`${a.name} now follows the property line's bends where its corners sit on it.`);
      }
    } else {
      const t = hub.trails.find((r) => r.id === mode.id);
      if (t) hub.saveTrail(withParts(t, editRings));
    }
    if (linkedNames.length) setNotice(`Moved the shared corner${cornerMoves.length > 1 ? 's' : ''} on ${linkedNames.join(', ')} too.`);
    const selected: Selection = mode.target === 'property' ? { kind: 'property', id: mode.id } : mode.target === 'section' ? { kind: 'section', id: mode.id } : mode.target === 'area' ? { kind: 'area', id: mode.id } : { kind: 'trail', id: mode.id };
    cancelMode();
    setSelection(selected);
  }, [mode, editRings, hub, cancelMode, cornerMoves, linkCorners]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trails near the shape being reshaped, for "Follow a trail".
  const NEAR_TRAIL_M = 150;
  const nearTrails = (() => {
    if (mode.kind !== 'edit' || mode.target === 'trail' || !editRings) return [];
    const pts = editRings.flat();
    if (pts.length === 0) return [];
    const scaleX = 111320 * Math.cos((pts[0][1] * Math.PI) / 180);
    const [w, s, e, n] = pts.reduce(([a, b, c, d], p) => [Math.min(a, p[0]), Math.min(b, p[1]), Math.max(c, p[0]), Math.max(d, p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    const padX = NEAR_TRAIL_M / scaleX;
    const padY = NEAR_TRAIL_M / 110540;
    return hub.trails
      .filter((t) => trailParts(t).some((part) => part.some((p) => p[0] >= w - padX && p[0] <= e + padX && p[1] >= s - padY && p[1] <= n + padY)))
      .map((t) => ({ id: t.id, name: t.name }));
  })();
  // The shape's edge moves onto the trail wherever it runs beside it (Undo puts it back).
  // Areas that run over this one, and how each looks with it cut out of them
  // (a hole where it sits inside, or cut back along its edge). Areas inside it are left alone.
  const cutTargetsFor = (record: MapArea): { area: MapArea; geometry: AreaGeometry }[] => {
    const cutters = record.geometry.type === 'Polygon' ? [record.geometry.coordinates[0]] : record.geometry.coordinates.map((p) => p[0]);
    const out: { area: MapArea; geometry: AreaGeometry }[] = [];
    for (const area of hub.areas) {
      if (area.id === record.id || area.deletedAt || !booleanIntersects(area.geometry, record.geometry)) continue;
      let geometry: AreaGeometry = area.geometry;
      for (const ring of cutters) geometry = cutOut(geometry, ring) ?? geometry;
      if (geometry !== area.geometry) out.push({ area, geometry });
    }
    return out;
  };

  // Line up a stretch, all on the map: click a corner, click another, then click
  // the neighbor (an area, section, property line or trail). The stretch between
  // the two corners (the side facing the neighbor) is swapped for its edge.
  const pickCorner = (ring: number, index: number) => {
    if (!editRings) return;
    const picks = stretch && stretch.ring === ring ? stretch.picks : [];
    if (picks.length === 1 && picks[0] === index) {
      setStretch(null);
      setNotice(null);
      return;
    }
    if (picks.length !== 1) {
      setStretch({ ring, picks: [index] });
      setNotice('Click another corner: the stretch between the two will be lined up.');
      return;
    }
    setStretch({ ring, picks: [picks[0], index] });
    setNotice('Now click the area, section, property line or trail to line this stretch up with. Click a corner to start over.');
  };
  const clickShapesWhileEditing = (hits: { kind: 'area' | 'section' | 'property' | 'trail'; id: string }[]) => {
    if (mode.kind !== 'edit' || mode.target === 'trail' || !editRings || !stretch) return;
    if (stretch.picks.length < 2) {
      setStretch(null);
      setNotice(null);
      return;
    }
    const own = (h: { kind: string; id: string }) => h.kind === mode.target && h.id === mode.id;
    // An area wins over the section it sits in; then a trail, then the property line.
    const order = ['area', 'section', 'trail', 'property'] as const;
    const hit = order.map((k) => hits.find((h) => h.kind === k && !own(h))).find(Boolean);
    if (!hit) {
      setNotice('Click right on a neighboring area, section, property line or trail (or a corner to start over).');
      return;
    }
    const found =
      hit.kind === 'area'
        ? hub.areas.find((a) => a.id === hit.id)
        : hit.kind === 'section'
          ? hub.sections.find((x) => x.id === hit.id)
          : hit.kind === 'property'
            ? hub.properties.find((p) => p.id === hit.id)
            : null;
    const trail = hit.kind === 'trail' ? hub.trails.find((t) => t.id === hit.id) : null;
    const targets = found ? 'boundary' in found ? ringsOfShapes([found.boundary]) : edgesFacing(editRings[stretch.ring], found.geometry) : trail ? trailParts(trail) : [];
    const name = found ? (hit.kind === 'property' ? `the property line of ${found.name}` : found.name) : (trail?.name ?? 'the trail');
    const result = matchStretch(editRings[stretch.ring], stretch.picks[0], stretch.picks[1], targets, targets.map(() => hit.kind === 'trail'));
    setStretch(null);
    if (!result) {
      setNotice(`That stretch is more than ${MATCH_REACH_M} m from ${name}. Drag a corner closer, then try again.`);
      return;
    }
    setEditHistory((h) => [...h, editRings]);
    setEditRings(editRings.map((r, n) => (n === stretch.ring ? result.ring : r)));
    setNotice(`That stretch now lines up with ${name}. Undo puts it back; Done saves it.`);
  };

  const followTrailEdge = (id: string | 'all') => {
    if (!editRings) return;
    setStretch(null);
    if (id === 'fit') {
      const next = editRings.map((ring) => {
        const closed = [...ring, ring[0]];
        const prop = propertyRingFor(closed);
        const result = prop ? fitInside(closed, prop) : closed;
        return result === closed ? ring : result.slice(0, -1);
      });
      if (next.every((ring, i) => ring === editRings[i])) {
        setNotice("It doesn't stick out past the property line.");
        return;
      }
      setEditHistory((h) => [...h, editRings]);
      setEditRings(next);
      setNotice('Cut to the property line. Undo puts it back; Done saves it.');
      return;
    }
    const parts = (id === 'all' ? hub.trails.filter((t) => nearTrails.some((n) => n.id === t.id)) : hub.trails.filter((t) => t.id === id)).flatMap(trailParts);
    const next = editRings.map((ring) => {
      const closed = [...ring, ring[0]];
      const result = followTrail(closed, parts);
      return result === closed ? ring : result.slice(0, -1);
    });
    const name = id === 'all' ? 'the trails' : (hub.trails.find((t) => t.id === id)?.name ?? 'the trail');
    if (next.every((ring, i) => ring === editRings[i])) {
      setNotice(`No edge runs within about ${Math.round(TRAIL_FOLLOW_DISTANCE_M * 3.28)} ft of ${name}. Drag a corner closer, then try again.`);
      return;
    }
    setEditHistory((h) => [...h, editRings]);
    setEditRings(next);
    setNotice(`The edge now follows ${name} where it ran beside it. Undo puts it back; Done saves it.`);
  };

  const undoEdit = useCallback(() => {
    setEditHistory((history) => {
      if (history.length === 0) return history;
      setEditRings(history[history.length - 1]);
      return history.slice(0, -1);
    });
  }, []);

  const startMode = (next: Mode) => {
    setSelection(null);
    setDraftPoints([]);
    setMode(next);
  };

  // A drawn shape's edges that run along a trail or road move onto it, so it's
  // the shape's true border. Returns the ring (the same one if nothing changed)
  // and the names of the trails it now follows.
  const followDrawnTrails = (ring: Position[]): { ring: Position[]; names: string[] } => {
    if (!hub.settings.snapping.enabled || hub.settings.snapping.trails === false) return { ring, names: [] };
    const names: string[] = [];
    let next = ring;
    for (const t of hub.trails) {
      const result = followTrail(next, trailParts(t));
      if (result !== next) {
        names.push(t.name);
        next = result;
      }
    }
    return { ring: next, names };
  };
  const followedNote = (name: string, names: string[]) =>
    names.length ? ` ${name} follows ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`} where you drew along it.` : '';

  const propertyRingFor = (ring: Position[]): Position[] | null => {
    const rings = ringsOfShapes(hub.properties.map((p) => p.boundary));
    const holds = (r: Position[], p: Position) => {
      let hit = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit;
      }
      return hit;
    };
    // Corners snapped onto the line count as neither, so points along the edges are counted too.
    const probes = ring.slice(0, -1).flatMap((p, i) => {
      const q = ring[i + 1];
      return [p, ...[0.25, 0.5, 0.75].map((t) => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])];
    });
    const scored = rings.map((r) => ({ r, n: probes.filter((p) => holds(r, p)).length }));
    const best = scored.sort((a, b) => b.n - a.n)[0];
    return best && best.n > 0 ? best.r : null;
  };
  // The draft shape sticks out past its property line (for "Fit to property line").
  const draftSticksOut = (() => {
    if (mode.kind !== 'draw' || (mode.target !== 'section' && mode.target !== 'area') || draftPoints.length < 3) return false;
    const ring = [...draftPoints, draftPoints[0]];
    const prop = propertyRingFor(ring);
    return prop !== null && sticksOut(ring, prop);
  })();

  const finishDrawing = useCallback((fit = false) => {
    if (mode.kind !== 'draw' || draftPoints.length < (mode.target === 'trail' ? 2 : 3)) return;
    if (mode.target === 'trail') {
      const record: MapTrail = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, draftPoints[0])?.id ?? null,
        kind: mode.trailKind,
        name: nextName(TRAIL_KINDS[mode.trailKind].label, hub.trails),
        line: { type: 'LineString', coordinates: draftPoints },
        notes: null,
        source: 'drawn',
      };
      hub.saveTrail(record);
      setSelection({ kind: 'trail', id: record.id });
      cancelMode();
      return;
    }
    const drawnGeometry = pointsToPolygon(draftPoints);
    // Fit to property line: what sticks out past it is cut off along the line.
    const prop = fit ? propertyRingFor(drawnGeometry.coordinates[0]) : null;
    const fitted = prop ? fitInside(drawnGeometry.coordinates[0], prop) : drawnGeometry.coordinates[0];
    const followed = followDrawnTrails(fitted);
    const geometry = { ...drawnGeometry, coordinates: [followed.ring] };
    if (mode.target === 'property') {
      const record = {
        ...newRecordFields(),
        name: nextName('Property', hub.properties),
        owner: null,
        source: 'drawn' as const,
        boundary: geometry,
        notes: null,
      };
      hub.saveProperty(record);
      setSelection({ kind: 'property', id: record.id });
      if (followed.names.length) setNotice(followedNote(record.name, followed.names).trim());
    } else if (mode.target === 'section') {
      const drawn = geometry.coordinates[0];
      const ring = hub.settings.snapping.enabled ? followDrawn(drawn, ringsOfShapes(hub.properties.map((p) => p.boundary)), ringsOfShapes([...hub.areas, ...hub.sections].map((n) => n.geometry))) : drawn;
      const record = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, draftPoints[0])?.id ?? null,
        name: nextName('Section', hub.sections),
        geometry: { ...geometry, coordinates: [ring] },
        notes: null,
      };
      hub.saveSection(record);
      setSelection({ kind: 'section', id: record.id });
      const notes = [ring !== drawn ? `${record.name} follows the property line where you drew close to it.` : '', followedNote(record.name, followed.names).trim()].filter(Boolean);
      if (notes.length) setNotice(notes.join(' '));
    } else {
      const label = areaTypeInfo(mode.areaType, hub.settings).label;
      const drawn = geometry.coordinates[0];
      const ring = hub.settings.snapping.enabled ? followDrawn(drawn, ringsOfShapes(hub.properties.map((p) => p.boundary)), ringsOfShapes([...hub.areas, ...hub.sections].map((n) => n.geometry))) : drawn;
      const record = {
        ...newRecordFields(),
        propertyId: propertyContaining(hub.properties, draftPoints[0])?.id ?? null,
        type: mode.areaType,
        name: nextName(label, hub.areas),
        geometry: { ...geometry, coordinates: [ring] },
        notes: null,
      };
      hub.saveArea(record);
      setSelection({ kind: 'area', id: record.id });
      const notes = [ring !== drawn ? `${record.name} follows the property line where you drew close to it.` : '', followedNote(record.name, followed.names).trim()].filter(Boolean);
      if (notes.length) setNotice(notes.join(' '));
    }
    cancelMode();
  }, [mode, draftPoints, hub, cancelMode]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    draftPoints, setDraftPoints, editRings, setEditRings, stretch, setStretch, linkCorners, setLinkCorners, lastCut, setLastCut, editHistory, setEditHistory, cancelMode, linkedCorners, cornerMoved, startEdit, editLine, finishEdit, nearTrails, cutTargetsFor, pickCorner, clickShapesWhileEditing, followTrailEdge, undoEdit, startMode, draftSticksOut, finishDrawing,
  };
}
