
import { useHubData } from '@/data/HubDataProvider';
import { offsetPosition } from '@/lib/geo';
import { metersBetween, trailParts, trailStyle } from '@/lib/trails';
import { huntPosition, kindInfo } from '@/lib/reports';
import { ringsOf as ringsOfShapes } from '@/lib/snap';
import { areaTypeInfo, propertyColor } from '@/lib/styles';
import { type MapLayersState } from '@/map/layers';
import { type HuntSpotView, type SightingView } from '@/map/MapView';
import type { HuntReport } from '@/types/models';
import { type Mode } from '@/app/mode';

// Hunts from no stand within this many meters of each other count as one spot.
export const SAME_SPOT_M = 20;

export interface MapViewsInput {
  layers: MapLayersState;
  hub: ReturnType<typeof useHubData>;
  mode: Mode;
}

// What the map draws beyond the saved shapes and pins: deer from hunt reports,
// new spots hunted from, the lines a new shape can snap onto, and the shape being
// reshaped (with its color and name for the edit bar).
export function mapViews(input: MapViewsInput) {
  const { layers, hub, mode } = input;
  // Deer from hunt reports. Ones not placed on the map are spread in a small
  // ring around their stand so several sightings don't hide each other.
  const SIGHTING_RING_M = 18;
  const YARD_M = 0.9144;
  const sightingViews: SightingView[] = [];
  if (layers.sightings) {
    for (const report of hub.reports) {
      const position = huntPosition(report, hub.markers);
      const stand = position ? { lng: position[0], lat: position[1] } : null;
      const unplaced = report.sightings.filter((s) => s.lat === null && !s.fromStand);
      for (const s of report.sightings) {
        let at: [number, number] | null = s.lat !== null && s.lng !== null ? [s.lng, s.lat] : null;
        if (!at && stand && s.fromStand) {
          // Tapped on the phone as "about this far, this way" from the stand.
          at = offsetPosition(stand.lng, stand.lat, s.fromStand.bearingDeg, s.fromStand.yards * YARD_M);
        } else if (!at && stand) {
          at = offsetPosition(stand.lng, stand.lat, (360 * unplaced.indexOf(s)) / Math.max(1, unplaced.length), SIGHTING_RING_M);
        }
        const info = kindInfo(s.kind);
        // Where it went, when the line was drawn on the phone.
        const went = stand && s.wentTo && s.lat === null ? offsetPosition(stand.lng, stand.lat, s.wentTo.bearingDeg, s.wentTo.yards * YARD_M) : null;
        const came = stand && s.cameFrom && s.lat === null ? offsetPosition(stand.lng, stand.lat, s.cameFrom.bearingDeg, s.cameFrom.yards * YARD_M) : null;
        if (at)
          sightingViews.push({
            reportId: report.id,
            id: s.id,
            lng: at[0],
            lat: at[1],
            headingDeg: s.headingDeg,
            kind: s.kind,
            color: info.color,
            ...(went ? { wentTo: went } : {}),
            ...(came ? { cameFrom: came } : {}),
            ...(info.deer ? {} : { icon: info.icon }),
          });
      }
    }
  }

  // New spots hunted from (no stand), with hunts within 20 m of each other counted as one spot.
  const spotGroups: { at: [number, number]; reports: HuntReport[] }[] = [];
  for (const report of hub.reports) {
    if (!report.spot || report.standId) continue;
    const at: [number, number] = [report.spot.lng, report.spot.lat];
    const group = spotGroups.find((g) => metersBetween(g.at, at) < SAME_SPOT_M);
    if (group) group.reports.push(report);
    else spotGroups.push({ at, reports: [report] });
  }
  const huntSpotViews: HuntSpotView[] = layers.huntSpots
    ? spotGroups.map((g) => {
        const newest = [...g.reports].sort((a, b) => b.start.localeCompare(a.start))[0];
        const named = g.reports.find((r) => r.spot?.name)?.spot?.name;
        return { id: g.reports[0].id, at: g.at, name: named ?? 'New spot', hunts: g.reports.length, reportId: newest.id };
      })
    : [];


  // Lines a new shape can snap onto: property lines always, plus section and
  // area edges when drawing a section, area or trail, so neighbors share an edge.
  const editing = mode.kind === 'edit' ? mode : null;
  const snapRings =
    mode.kind === 'trailPick'
      ? hub.trails.filter((t) => (mode.action !== 'join') === (t.id === mode.id)).flatMap(trailParts)
      : mode.kind === 'draw' || editing
      ? [
          ...ringsOfShapes([
            ...hub.properties.filter((p) => p.id !== editing?.id).map((p) => p.boundary),
            ...(mode.kind === 'draw' && mode.target === 'property' ? [] : hub.sections.filter((s) => s.id !== editing?.id).map((s) => s.geometry)),
            // Areas share edges with the areas next to them.
            ...(mode.kind === 'draw' && mode.target === 'property' ? [] : hub.areas.filter((a) => a.id !== editing?.id).map((a) => a.geometry)),
          ]),
          // Trails can join existing trails, and shapes snap to trails and roads.
          ...((mode.kind === 'draw' && mode.target === 'trail') || editing?.target === 'trail' || hub.settings.snapping.trails !== false
            ? hub.trails.filter((t) => t.id !== editing?.id).flatMap(trailParts)
            : []),
        ]
      : [];

  // The shape being reshaped: its color and name for the map and the edit bar.
  let editColor = '#ffffff';
  let editTitle = '';
  if (mode.kind === 'edit') {
    if (mode.target === 'property') {
      const p = hub.properties.find((r) => r.id === mode.id);
      [editColor, editTitle] = [propertyColor(p ?? null, hub.settings), `${p?.name ?? 'property'} line`];
    } else if (mode.target === 'section') {
      [editColor, editTitle] = ['#f7efe6', hub.sections.find((r) => r.id === mode.id)?.name ?? 'section'];
    } else if (mode.target === 'area') {
      const a = hub.areas.find((r) => r.id === mode.id);
      [editColor, editTitle] = [a ? areaTypeInfo(a.type, hub.settings).color : '#ffffff', a?.name ?? 'area'];
    } else {
      const t = hub.trails.find((r) => r.id === mode.id);
      [editColor, editTitle] = [t ? trailStyle(t, hub.settings.trailStyles).color : '#ffffff', t?.name ?? 'trail'];
    }
  }


  return { editing, editColor, snapRings, sightingViews, huntSpotViews, editTitle };
}
