// The phone's Map tab: the camp map from the hub (property lines, sections,
// areas, trails and pins) over USGS satellite, topo or lidar, with where you
// are from GPS. Each property's map can be saved on the phone, so it all works
// in the woods with no signal (GPS doesn't need any).
import 'maplibre-gl/dist/maplibre-gl.css';

import type { Feature, FeatureCollection, Position } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { Icon } from '@/components/Icon';
import { bearingDeg } from '@/field/distance';
import { phoneStandCards, phoneTodos } from '@/field/StandNotes';
import type { StandOnMap } from '@/field/StandsTab';
import type { FieldData, FieldStand, MapLabelKind, MapLineKind, MapSize, PhoneLidarStyle } from '@/field/fieldData';
import type { FieldPin } from '@/types/models';
import { clearSavedTiles, saveTile, storageUsedMb, tileStoreAvailable, turnOnSavedTiles } from '@/field/tileStore';
import type { CampMap } from '@/lib/campMap';
import { isHuntingSpot, pinTypeInfo } from '@/lib/featureTypes';
import { boundsOf } from '@/lib/geo';
import { iconSvg } from '@/lib/icons';
import { isTodo } from '@/lib/standCards';
import { compassPointOf } from '@/lib/standRating';
import { formatDistance, lineLengthM, metersBetween } from '@/lib/trails';
import { labelHidden, lineHidden, pinsHidden, quickOn, QUICK_TOGGLES, showOne, toggleQuick } from '@/field/mapShow';
import { RATING_COLORS, StandVerdict, WindBar } from '@/field/StandForecast';
import type { StandPicks } from '@/field/useStandPicks';
import { addScentLayers, addStreakLayer, coneFeatures, flowStreaks, thermalFeatures } from '@/map/scentDrawing';
import { AERIAL_TILE_URL, buildBaseStyle, DEFAULT_LAYERS, isDeviceLidar, LAYER_IDS, lidarStyleTiles, MO_AERIAL_TILE_URL, retryFailedTiles, setUpMapLibre } from '@/map/layers';
import { DEFAULT_OFFLINE_RADIUS_M, planDownload, runDownload } from '@/map/offline';

type Base = 'satellite' | 'esri' | 'topo' | 'lidar' | 'infrared';
type Fix = { lat: number; lng: number; accuracyM: number };
type Tool = 'pin' | 'walk' | 'soil';
// A pin tapped on the map: one from the hub (moving it asks the hub), or one of
// this phone's own the hub doesn't have yet (moving it just moves it).
type Picked = { id: string; source: 'hub' | 'mine'; type: string; name: string; kind: string; lat: number; lng: number };

// The phone has no 3D, so its saved maps leave the terrain tiles out.
// The maps to pick from. A property's offline save always keeps topo (about
// 1 MB a property); satellite photos (with Missouri's 6 inch ones where a
// property is in Missouri) and lidar are kept too when picked in Offline maps.
// Infrared is for looking while there's signal.
// Infrared is hub only; a phone that had it picked opens on topo.
const PHONE_BASES: Base[] = ['topo', 'satellite', 'lidar'];
const PHONE_CONTOURS = false;
type SaveExtras = NonNullable<NonNullable<FieldData['mapView']>['saveExtras']>;
function savedBases(extras: SaveExtras): Base[] {
  return [...(extras.topo !== false ? (['topo'] as const) : []), ...(extras.photos ? (['satellite'] as const) : []), ...(extras.lidar ? (['lidar'] as const) : [])];
}
// The maps that can be saved, with what turns each on in saveExtras.
const SAVE_CHOICES: { base: Base; key: keyof SaveExtras; label: string; detail: string }[] = [
  { base: 'topo', key: 'topo', label: 'Topo', detail: 'Contours, creeks and roads. Small.' },
  { base: 'satellite', key: 'photos', label: 'Satellite photos', detail: "The sharpest photos up close, with Missouri's 6 inch photos for a property in Missouri." },
  { base: 'lidar', key: 'lidar', label: 'Lidar', detail: 'The shaded ground: benches, draws, ditches and old roads.' },
];
function phoneSkip(saved: Base[]): string[] {
  return [
    '3D terrain',
    ...(saved.includes('satellite') ? [] : ['Satellite', 'Satellite close-up', 'Missouri 6 inch close-up']),
    ...(saved.includes('topo') ? [] : ['Topo']),
    ...(saved.includes('lidar') ? [] : ['Lidar']),
  ];
}
// Saved maps: what's included, so a change can ask for a fresh save.
// Lidar drawn on the phone saves the elevation it's drawn from ("lidar:dem"),
// which both of its styles use; the USGS picture is plain "lidar".
const phoneLayers = (saved: Base[], lidarStyle: PhoneLidarStyle) =>
  [...saved.map((b) => (b === 'lidar' && isDeviceLidar(lidarStyle) ? 'lidar:dem' : b)), ...(PHONE_CONTOURS ? ['contours10'] : [])].join(',');
const LIDAR_CHOICES: [PhoneLidarStyle, string][] = [
  ['stretch', 'USGS'],
  ['shade', 'Sharp'],
  ['relief', 'Micro-relief'],
];
const PHOTO_CHOICES: ['usgs' | 'esri', string][] = [
  ['usgs', 'USGS'],
  ['esri', 'Esri'],
];
// The device-drawn lidar style a map's elevation tiles are set to, so they're only reloaded on a change.
const demStyle = new WeakMap<maplibregl.Map, PhoneLidarStyle>();
const BASE_LABELS: Record<Base, string> = { topo: 'Topo', satellite: 'Satellite', esri: 'Esri photos', lidar: 'Lidar', infrared: 'Infrared' };
// Topo tiles stop at zoom 16; a little past that is still readable.
const MAX_ZOOM: Record<Base, number> = { topo: 17.5, satellite: 19, esri: 19.5, lidar: 19, infrared: 19 };
// Sign and cameras: small dots with no name (tap one to see it), so they
// don't crowd out the stands.
const SMALL_PINS = ['rub', 'scrape', 'camera'];

// Names on the phone map, by kind, and which show until you pick.
const LABEL_KINDS: { kind: MapLabelKind; label: string; on: boolean }[] = [
  { kind: 'properties', label: 'Properties', on: true },
  { kind: 'sections', label: 'Sections', on: true },
  { kind: 'areas', label: 'Areas', on: false },
  { kind: 'trails', label: 'Trails', on: false },
  { kind: 'stands', label: 'Stands and blinds', on: true },
  { kind: 'pins', label: 'Other pins', on: true },
  { kind: 'small', label: 'Rubs, scrapes, cameras', on: false },
];
const LINE_KINDS: { kind: MapLineKind; label: string; layers: string[] }[] = [
  { kind: 'property', label: 'Property lines', layers: ['property-line'] },
  { kind: 'section', label: 'Section lines', layers: ['section-line'] },
  { kind: 'area', label: 'Areas', layers: ['area-fill', 'area-line'] },
  { kind: 'trail', label: 'Trails', layers: ['trail-line', 'trail-dashed'] },
];
// Standard is what used to be Small, which reads best on a phone.
const SIZES: { size: MapSize; label: string }[] = [
  { size: 'smaller', label: 'Smaller' },
  { size: 'small', label: 'Standard' },
  { size: 'medium', label: 'Larger' },
];
const PIN_SCALE: Record<MapSize, number> = { smaller: 0.55, small: 0.75, medium: 1, large: 1 };
const LINE_SCALE: Record<MapSize, number> = { smaller: 0.4, small: 0.6, medium: 1, large: 1 };
const TEXT_SCALE: Record<MapSize, number> = { smaller: 0.72, small: 0.85, medium: 1, large: 1 };
// A size saved before (Large) counts as Larger.
const sizeOf = (size: MapSize | undefined): MapSize => (size === 'large' ? 'medium' : (size ?? 'small'));
// Line widths at medium; the line size multiplies them.
const LINE_WIDTHS: Record<string, maplibregl.ExpressionSpecification | number> = {
  'area-line': 1.5,
  'section-line': 2,
  'property-line': 3,
  'trail-line': ['get', 'px'],
  'trail-dashed': ['get', 'px'],
};

// Where a trail's name goes: the middle point of its longest line.
function trailMiddle(lines: Position[][]): [number, number] | null {
  const line = [...lines].sort((a, b) => b.length - a.length)[0];
  if (!line?.length) return null;
  const p = line[Math.floor(line.length / 2)];
  return [p[0], p[1]];
}
// Tiles fetched at once. The browser allows about 6 per server, and the maps come
// from four servers, so the list is mixed to keep them all busy at once.
const SAVE_AT_ONCE = 12;
const SECTION_COLOR = '#f7efe6';

// Close-up photos: USGS's are by far the slowest to fetch. Where Missouri's 6
// inch photos cover a spot they're drawn on top, so the USGS one is skipped.
// Missouri's server sends a JPEG inside the state and a blank PNG outside it,
// which is what decides, right up to the state line.
const isUsgsCloseUp = (url: string) => url.startsWith(AERIAL_TILE_URL.split('?')[0]);
const isMoCloseUp = (url: string) => url.startsWith(MO_AERIAL_TILE_URL.split('?')[0]);
const bboxOf = (url: string) => url.match(/bbox=([^&]+)/)?.[1] ?? url;
const ME_COLOR = '#2f8fff';
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// A circle around a point, `meters` across each way, as a polygon.
function circle(lng: number, lat: number, meters: number): Feature {
  const ring: Position[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * 2 * Math.PI;
    ring.push([lng + (Math.sin(a) * meters) / (111_320 * Math.cos((lat * Math.PI) / 180)), lat + (Math.cos(a) * meters) / 110_540]);
  }
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} };
}

// Takes turns between servers: one from each, then the next from each.
function mixByServer(urls: string[]): string[] {
  const byHost = new Map<string, string[]>();
  for (const url of urls) {
    const host = new URL(url).host;
    byHost.set(host, [...(byHost.get(host) ?? []), url]);
  }
  const lists = [...byHost.values()];
  const mixed: string[] = [];
  for (let i = 0; mixed.length < urls.length; i++) for (const list of lists) if (i < list.length) mixed.push(list[i]);
  return mixed;
}

const yards = (m: number) => (m < 1600 ? `${Math.round(m * 1.0936)} yd` : `${(m / 1609.34).toFixed(1)} mi`);

function campFeatures(map: CampMap | null): FeatureCollection {
  if (!map) return EMPTY;
  const features: Feature[] = [
    ...map.areas.map((a): Feature => ({ type: 'Feature', geometry: a.geometry, properties: { kind: 'area', color: a.color } })),
    ...map.sections.map((s): Feature => ({ type: 'Feature', geometry: s.geometry, properties: { kind: 'section', color: SECTION_COLOR } })),
    ...map.properties.map((p): Feature => ({ type: 'Feature', geometry: p.boundary, properties: { kind: 'property', color: p.color } })),
    ...map.trails.map((t): Feature => ({
      type: 'Feature',
      geometry: { type: 'MultiLineString', coordinates: t.lines },
      properties: { kind: 'trail', color: t.color, dashed: t.dashed, px: t.px },
    })),
  ];
  return { type: 'FeatureCollection', features };
}

// Where a name goes for an outline: the middle of its box.
const middleOf = (geometry: Parameters<typeof boundsOf>[0]): [number, number] => {
  const [w, s, e, n] = boundsOf(geometry);
  return [(w + e) / 2, (s + n) / 2];
};

function addCampLayers(map: maplibregl.Map) {
  map.addSource('camp', { type: 'geojson', data: EMPTY });
  map.addSource('walk', { type: 'geojson', data: EMPTY });
  map.addSource('me', { type: 'geojson', data: EMPTY });
  const polygons: maplibregl.FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'camp', filter: ['all', polygons, ['==', ['get', 'kind'], 'area']], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'camp', filter: ['all', polygons, ['==', ['get', 'kind'], 'area']], paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
  map.addLayer({
    id: 'section-line',
    type: 'line',
    source: 'camp',
    filter: ['all', polygons, ['==', ['get', 'kind'], 'section']],
    paint: { 'line-color': SECTION_COLOR, 'line-width': 2, 'line-opacity': 0.9, 'line-dasharray': [4, 2] },
  });
  map.addLayer({ id: 'property-line', type: 'line', source: 'camp', filter: ['all', polygons, ['==', ['get', 'kind'], 'property']], paint: { 'line-color': ['get', 'color'], 'line-width': 3 } });
  const trails: maplibregl.FilterSpecification = ['==', ['get', 'kind'], 'trail'];
  map.addLayer({ id: 'trail-line', type: 'line', source: 'camp', filter: ['all', trails, ['!', ['get', 'dashed']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'px'] } });
  map.addLayer({ id: 'trail-dashed', type: 'line', source: 'camp', filter: ['all', trails, ['get', 'dashed']], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'px'], 'line-dasharray': [3, 2] } });
  addScentLayers(map);
  addStreakLayer(map);
  map.addLayer({ id: 'walk-line', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#f08a24', 'line-width': 4 } });
  map.addLayer({ id: 'me-accuracy', type: 'fill', source: 'me', paint: { 'fill-color': ME_COLOR, 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'me-accuracy-line', type: 'line', source: 'me', paint: { 'line-color': ME_COLOR, 'line-width': 1, 'line-opacity': 0.5 } });
}

function setBase(map: maplibregl.Map, base: Base, contours: boolean, lidarStyle: PhoneLidarStyle) {
  const device = isDeviceLidar(lidarStyle);
  if (device && demStyle.get(map) !== lidarStyle) {
    demStyle.set(map, lidarStyle);
    (map.getSource('lidarDem') as maplibregl.RasterTileSource | undefined)?.setTiles(lidarStyleTiles(lidarStyle));
  }
  const show = (id: string, on: boolean) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  // Infrared shows the satellite photos underneath while its slow tiles come in.
  const photos = base === 'satellite' || base === 'infrared';
  show(LAYER_IDS.satellite, photos);
  show(LAYER_IDS.aerial, photos);
  show(LAYER_IDS.aerialMo, photos);
  show(LAYER_IDS.topo, base === 'topo');
  show(LAYER_IDS.esri, base === 'esri');
  show(LAYER_IDS.infrared, base === 'infrared');
  show(LAYER_IDS.lidar, base === 'lidar' && !device);
  show(LAYER_IDS.lidarDem, base === 'lidar' && device);
  show(LAYER_IDS.contours, contours);
  // Black lines read poorly on photos, so they're lightened there.
  map.setPaintProperty(LAYER_IDS.contours, 'raster-brightness-min', base === 'topo' || base === 'lidar' ? 0 : 0.85);
  // Cream section lines vanish on the light topo map, so they're dark there.
  map.setPaintProperty('section-line', 'line-color', base === 'topo' ? '#5a3d2b' : SECTION_COLOR);
}

// A row in the Labels sheet: a name (with the pin's color) and an on/off switch,
// the whole row tappable.
function SwitchRow(props: { label: string; on: boolean; dot?: string; onToggle(): void }) {
  return (
    <button className="fm-switch-row" role="switch" aria-checked={props.on} onClick={props.onToggle}>
      {props.dot && <i className="fm-switch-dot" style={{ background: props.dot }} aria-hidden />}
      <span className="fm-switch-label">{props.label}</span>
      <span className={`fm-switch${props.on ? ' on' : ''}`} aria-hidden />
    </button>
  );
}

function labelEl(text: string, className: string): HTMLElement {
  const el = document.createElement('div');
  el.classList.add('fm-label', className);
  el.textContent = text;
  return el;
}

export function MapTab(props: {
  visible: boolean;
  data: FieldData;
  fix: Fix | null;
  gpsError: string | null;
  onData(update: (d: FieldData) => FieldData): void;
  onMessage(text: string): void;
  // Drop a pin, walk a trail or an area, and soil tests: opened from the Drop pin button and its menu.
  tools: Record<Tool, ReactNode>;
  // A spot held on the map for the next pin, and setting it.
  pinSpot: { lat: number; lng: number } | null;
  onPinSpot(spot: { lat: number; lng: number } | null): void;
  // Wind and thermals from the stands, and whether they're showing.
  picks: StandPicks;
  wind: boolean;
  onWind(on: boolean): void;
  // A stand opened from the Stands tab. `n` changes each time, so the same one can be opened again.
  openStand: { stand: FieldStand; how: StandOnMap; n: number } | null;
}) {
  const { visible, data, fix } = props;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const prefs = data.mapView ?? {};
  // The map picked, and what's drawn: Satellite from Esri draws the Esri photos.
  const pickedBase: Base = prefs.base === 'esri' ? 'satellite' : prefs.base && PHONE_BASES.includes(prefs.base) ? prefs.base : PHONE_BASES[0];
  const photoSource = prefs.base === 'esri' ? 'esri' : (prefs.photoSource ?? 'usgs');
  const base: Base = pickedBase === 'satellite' && photoSource === 'esri' ? 'esri' : pickedBase;
  const extras = prefs.saveExtras ?? {};
  const SAVED_BASES = savedBases(extras);
  const lidarStyle: PhoneLidarStyle = prefs.lidarStyle ?? 'stretch';
  const PHONE_LAYERS = phoneLayers(SAVED_BASES, lidarStyle);
  const labelOn = (kind: MapLabelKind) => !labelHidden(prefs, kind) && labelPicked(kind);
  const labelPicked = (kind: MapLabelKind) => prefs.labelKinds?.[kind] ?? (prefs.labels === false ? false : LABEL_KINDS.find((k) => k.kind === kind)!.on);
  const lineOn = (kind: MapLineKind) => !lineHidden(prefs, kind) && linePicked(kind);
  const linePicked = (kind: MapLineKind) => prefs.lineKinds?.[kind] ?? true;
  const pinSize = sizeOf(prefs.pinSize);
  const lineSize = sizeOf(prefs.lineSize);
  const textSize = sizeOf(prefs.textSize);
  const hiddenPins = prefs.hiddenPins ?? [];
  const allPinsHidden = pinsHidden(prefs);
  const hiddenKey = allPinsHidden ? 'all' : hiddenPins.join(',');
  // For the effects below: changes when any label choice does.
  const labelKey = LABEL_KINDS.map((k) => (labelOn(k.kind) ? 1 : 0)).join('');
  const lineKey = LINE_KINDS.map((k) => (lineOn(k.kind) ? 1 : 0)).join('');
  const [display, setDisplay] = useState(false);
  // The picked map's kinds (lidar styles, whose photos), dropped down from its button.
  const [kindsOpen, setKindsOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!kindsOpen) return;
    const away = (e: PointerEvent) => !pickerRef.current?.contains(e.target as Node) && setKindsOpen(false);
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [kindsOpen]);
  const setPrefs = (patch: NonNullable<FieldData['mapView']>) => props.onData((d) => ({ ...d, mapView: { ...d.mapView, ...patch } }));
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const [contours, setContours] = useState(false);
  const [follow, setFollow] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  // A pin being moved: the map slides under a cross in the middle, which marks the new spot.
  const [moving, setMoving] = useState<Picked | null>(null);
  const movingRef = useRef<Picked | null>(null);
  movingRef.current = moving;
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null);
  // Set when the cross was snapped to your GPS spot, for the pin's accuracy.
  const [usedGps, setUsedGps] = useState(false);
  const [sheet, setSheet] = useState(false);
  // The tool panel open over the bottom of the map, if any.
  const [tool, setTool] = useState<Tool | null>(null);
  // The Walk area / Soil test menu by the Drop pin button.
  const [addMenu, setAddMenu] = useState(false);
  // For the press-and-hold handler, made once with the map.
  const holdBlocked = useRef(false);
  holdBlocked.current = !!tool || !!moving;
  const onHoldRef = useRef<(spot: { lat: number; lng: number }) => void>(() => {});
  onHoldRef.current = (spot) => {
    setPicked(null);
    setAddMenu(false);
    props.onPinSpot(spot);
    setTool('pin');
  };
  const [saving, setSaving] = useState<{ id: string; done: number; total: number } | null>(null);
  const [usedMb, setUsedMb] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const meMarker = useRef<maplibregl.Marker | null>(null);
  const centered = useRef(false);
  const campMap = data.map ?? null;

  // The map, made once and kept while the page is open.
  useEffect(() => {
    setUpMapLibre();
    turnOnSavedTiles();
    const first = campMap?.properties[0];
    const map = new maplibregl.Map({
      container: box.current!,
      style: buildBaseStyle(),
      center: first ? middleOf(first.boundary) : data.stands[0] ? [data.stands[0].lng, data.stands[0].lat] : [-92.5, 38.5],
      zoom: first || data.stands[0] ? 15 : 6,
      maxZoom: MAX_ZOOM[base],
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    retryFailedTiles(map);
    map.on('load', () => {
      addCampLayers(map);
      setReady(true);
    });
    // Moving the map by hand stops following you.
    map.on('dragstart', () => {
      setFollow(false);
      setUsedGps(false);
    });
    // Press and hold on the map (one finger, without moving) drops a pin right
    // there; on a computer, right-click does.
    let hold: { timer: number; x: number; y: number } | null = null;
    const endHold = () => {
      if (hold) window.clearTimeout(hold.timer);
      hold = null;
    };
    const holdAt = (lng: number, lat: number) => {
      if (holdBlocked.current) return;
      navigator.vibrate?.(25);
      onHoldRef.current({ lat, lng });
    };
    map.on('touchstart', (e) => {
      endHold();
      if (e.originalEvent.touches.length !== 1) return;
      const { lng, lat } = e.lngLat;
      hold = { x: e.point.x, y: e.point.y, timer: window.setTimeout(() => {
        hold = null;
        holdAt(lng, lat);
      }, 550) };
    });
    map.on('touchmove', (e) => {
      if (hold && (e.originalEvent.touches.length !== 1 || Math.hypot(e.point.x - hold.x, e.point.y - hold.y) > 10)) endHold();
    });
    map.on('touchend', endHold);
    map.on('touchcancel', endHold);
    map.on('movestart', (e) => {
      if ((e as { originalEvent?: Event }).originalEvent) endHold();
    });
    map.on('contextmenu', (e) => {
      // Phones that also send a context menu on a long press: the timer has it.
      if ((e.originalEvent as PointerEvent).pointerType === 'touch') return;
      e.preventDefault();
      holdAt(e.lngLat.lng, e.lngLat.lat);
    });
    // Only while moving a pin, so panning normally doesn't redraw this panel.
    map.on('move', () => {
      if (!movingRef.current) return;
      const c = map.getCenter();
      setCenter({ lat: c.lat, lng: c.lng });
    });
    if (first) map.fitBounds(boundsOf(first.boundary), { padding: 40, duration: 0 });
    mapRef.current = map;
    return () => {
      abort.current?.abort();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // The spot held for the next pin: an orange ring on the map while the pin tool is open.
  const heldMarker = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    heldMarker.current?.remove();
    heldMarker.current = null;
    if (!map || !props.pinSpot || tool !== 'pin') return;
    const el = document.createElement('div');
    el.classList.add('fm-held-spot');
    heldMarker.current = new maplibregl.Marker({ element: el }).setLngLat([props.pinSpot.lng, props.pinSpot.lat]).addTo(map);
  }, [props.pinSpot, tool]);
  // Any tap on the map closes the Walk area / Soil test menu.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !addMenu) return;
    const close = () => setAddMenu(false);
    map.on('click', close);
    map.on('dragstart', close);
    return () => {
      map.off('click', close);
      map.off('dragstart', close);
    };
  }, [addMenu]);

  // Hidden tabs have no size; the map needs telling when it shows again.
  useEffect(() => {
    if (visible) mapRef.current?.resize();
  }, [visible]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    setBase(mapRef.current, base, contours, lidarStyle);
    mapRef.current.setMaxZoom(MAX_ZOOM[base]);
  }, [ready, base, contours, lidarStyle]);

  // Lines and outlines.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('camp') as maplibregl.GeoJSONSource).setData(campFeatures(campMap));
  }, [ready, campMap]);

  // Scent from the stands: every one's, or just the stand tapped.
  const { picks, wind } = props;
  const focusId = wind && picked && data.stands.some((s) => s.id === picked.id) ? picked.id : null;
  const windStand = focusId ? (picks.rated.find((r) => r.stand.id === focusId) ?? null) : null;
  // A stand at another property: get that one's forecast.
  const focusPlaceId = focusId ? picks.places.find((p) => p.stands.some((s) => s.id === focusId))?.id : undefined;
  useEffect(() => {
    if (focusPlaceId && focusPlaceId !== picks.place?.id) picks.onPlace(focusPlaceId);
  }, [focusPlaceId]);
  const scent = useMemo(() => {
    const shown = !wind ? [] : focusId ? (windStand ? [windStand] : []) : picks.rated;
    return {
      cones: shown.map((r) => ({ id: r.stand.id, rating: r.rating, cone: r.cone })),
      thermals: shown.flatMap((r) => (r.thermal?.path ? [{ id: r.stand.id, phase: r.thermal.phase, ends: r.thermal.ends, pull: r.thermal.pull, points: r.thermal.path }] : [])),
    };
  }, [wind, picks.rated, windStand, focusId]);
  const scentRef = useRef(scent);
  scentRef.current = scent;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('scent') as maplibregl.GeoJSONSource).setData(coneFeatures(scent.cones));
    (map.getSource('thermal') as maplibregl.GeoJSONSource).setData(thermalFeatures(scent.thermals));
  }, [ready, scent]);
  // The drifting streaks run only while they can be seen, and slower than on
  // the hub, to spare the battery.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !wind || !visible) return;
    const stop = flowStreaks(map, () => scentRef.current, 66);
    return () => {
      stop();
      (mapRef.current?.getSource('scent-arrows') as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY);
    };
  }, [ready, wind, visible]);

  // Tapping a stand while the wind shows moves it up, clear of its card.
  const windStandId = windStand?.stand.id;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !windStand) return;
    map.easeTo({ center: [windStand.stand.lng, windStand.stand.lat], offset: [0, -map.getContainer().clientHeight * 0.2], duration: 500 });
  }, [windStandId]);

  // Lines on or off, and how thick.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const { kind, layers } of LINE_KINDS) {
      for (const id of layers) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', lineOn(kind) ? 'visible' : 'none');
    }
    const k = LINE_SCALE[lineSize];
    for (const [id, width] of Object.entries(LINE_WIDTHS)) {
      if (map.getLayer(id)) map.setPaintProperty(id, 'line-width', typeof width === 'number' ? width * k : ['*', width, k]);
    }
  }, [ready, lineKey, lineSize]);

  // Pins and names: HTML markers, like the hub (no font server needed).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    markers.current.forEach((m) => m.remove());
    const list: maplibregl.Marker[] = [];
    const pin = (p: Picked & { color: string; mine?: boolean }) => {
      if (allPinsHidden || (p.type && hiddenPins.includes(p.type))) return;
      const small = !!p.type && SMALL_PINS.includes(p.type);
      const el = document.createElement('button');
      el.classList.add('fm-pin');
      el.dataset.pin = p.id;
      if (p.mine) el.classList.add('mine');
      if (small) el.classList.add('small');
      el.style.setProperty('--pin', p.color);
      el.append(document.createElement('i'));
      const stand = !!p.type && isHuntingSpot(p.type, data.pinTypes);
      if (stand && !p.mine) {
        const flag = document.createElement('span');
        flag.classList.add('fm-pin-flag');
        flag.innerHTML = iconSvg('flag', 13);
        el.append(flag);
      }
      if (labelOn(small ? 'small' : stand ? 'stands' : 'pins')) el.append(labelEl(p.name, 'fm-pin-name'));
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        setPicked({ id: p.id, source: p.source, type: p.type, name: p.name, kind: p.kind, lat: p.lat, lng: p.lng });
      });
      list.push(new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, (small ? -4 : -7) * PIN_SCALE[pinSize]] }).setLngLat([p.lng, p.lat]).addTo(map));
    };
    if (campMap) {
      for (const p of campMap.pins) pin({ id: p.id, source: 'hub', name: p.name || pinTypeInfo(p.type, data.pinTypes).label, kind: pinTypeInfo(p.type, data.pinTypes).label, lat: p.lat, lng: p.lng, color: p.color, type: p.type });
      const named = (text: string, className: string, at: [number, number]) => text && list.push(new maplibregl.Marker({ element: labelEl(text, className) }).setLngLat(at).addTo(map));
      if (labelOn('properties')) for (const p of campMap.properties) named(p.name, 'fm-property-name', middleOf(p.boundary));
      if (labelOn('sections')) for (const s of campMap.sections) named(s.name, 'fm-section-name', middleOf(s.geometry));
      if (labelOn('areas')) for (const a of campMap.areas) named(a.name, 'fm-area-name', middleOf(a.geometry));
      if (labelOn('trails'))
        for (const t of campMap.trails) {
          const at = trailMiddle(t.lines);
          if (at) named(t.name, 'fm-trail-name', at);
        }
    } else {
      // No map from the hub yet: the stands still show.
      for (const s of data.stands) pin({ id: s.id, source: 'hub', type: 'stand', name: s.name, kind: 'Stand', lat: s.lat, lng: s.lng, color: '#f08a24' });
    }
    // This phone's own pins the hub hasn't taken in yet, outlined.
    for (const p of data.pins.filter((p) => !p.deletedAt && !data.handled[p.id] && !p.soil)) {
      const info = pinTypeInfo(p.type, data.pinTypes);
      pin({ id: p.id, source: 'mine', name: p.note || info.label, kind: `${info.label} (yours, not on the hub yet)`, lat: p.lat, lng: p.lng, color: info.color, mine: true, type: p.type });
    }
    markers.current = list;
  }, [ready, campMap, data.stands, data.pins, data.handled, data.pinTypes, labelKey, pinSize, hiddenKey]);

  // Stands with something to do are flagged, and take their rating's color while the wind shows.
  const todos = useMemo(() => phoneTodos(data), [data.campBoard, data.notes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ratings = new Map(wind ? picks.rated.map((r) => [r.stand.id, r.rating]) : []);
    for (const m of markers.current) {
      const el = m.getElement();
      const rating = ratings.get(el.dataset.pin ?? '');
      el.classList.toggle('rated', !!rating);
      if (rating) el.style.setProperty('--rating', RATING_COLORS[rating]);
      el.classList.toggle('flagged', todos.has(el.dataset.pin ?? ''));
      el.classList.toggle('focused', focusId !== null && el.dataset.pin === focusId);
      el.classList.toggle('faded', focusId !== null && el.dataset.pin !== undefined && el.dataset.pin !== focusId);
    }
  }, [wind, focusId, picks.rated, todos, ready, campMap, data.stands, data.pins, data.handled, data.pinTypes, labelKey, pinSize, hiddenKey]);

  // The pin types on this map, for turning each on and off: stands and blinds first.
  const pinKinds = (() => {
    const types = new Set<string>();
    if (campMap) for (const p of campMap.pins) types.add(p.type);
    else if (data.stands.length) types.add('stand');
    for (const p of data.pins) if (!p.deletedAt && !data.handled[p.id] && !p.soil) types.add(p.type);
    return [...types]
      .map((type) => ({ type, info: pinTypeInfo(type, data.pinTypes), spot: isHuntingSpot(type, data.pinTypes) }))
      .sort((a, b) => Number(b.spot) - Number(a.spot) || a.info.label.localeCompare(b.info.label));
  })();

  useEffect(() => {
    for (const m of markers.current) m.getElement().classList.remove('fm-moving');
    if (!moving) return;
    const el = markers.current.find((m) => {
      const at = m.getLngLat();
      return Math.abs(at.lat - moving.lat) < 1e-9 && Math.abs(at.lng - moving.lng) < 1e-9;
    });
    el?.getElement().classList.add('fm-moving');
  }, [moving]);

  // The walk being recorded.
  const walk = data.activeWalk?.points ?? null;
  // Starting a walk follows you, so the line draws where you can see it.
  const walkId = data.activeWalk?.id ?? null;
  useEffect(() => {
    if (walkId) setFollow(true);
  }, [walkId]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('walk') as maplibregl.GeoJSONSource).setData(
      walk && walk.length > 1 ? { type: 'Feature', geometry: { type: 'LineString', coordinates: walk }, properties: {} } : EMPTY,
    );
  }, [ready, walk]);

  // You: a blue dot, with a ring for how sure the GPS is.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('me') as maplibregl.GeoJSONSource).setData(fix ? circle(fix.lng, fix.lat, fix.accuracyM) : EMPTY);
    if (!fix) {
      meMarker.current?.remove();
      meMarker.current = null;
      return;
    }
    if (!meMarker.current) {
      const el = document.createElement('div');
      el.classList.add('fm-me');
      meMarker.current = new maplibregl.Marker({ element: el }).setLngLat([fix.lng, fix.lat]).addTo(map);
    } else meMarker.current.setLngLat([fix.lng, fix.lat]);
    if (follow) map.easeTo({ center: [fix.lng, fix.lat], duration: 500 });
    // Without a camp map, start where you are.
    if (!centered.current && !campMap && data.stands.length === 0) {
      centered.current = true;
      map.jumpTo({ center: [fix.lng, fix.lat], zoom: 16 });
    }
  }, [ready, fix, follow]);

  const findMe = () => {
    const map = mapRef.current;
    if (!map) return;
    if (!fix) return props.onMessage(props.gpsError ?? 'Finding GPS… step out from under heavy cover if it takes a while.');
    setFollow(true);
    map.easeTo({ center: [fix.lng, fix.lat], zoom: Math.max(map.getZoom(), 16), duration: 600 });
  };

  const showAll = () => {
    const map = mapRef.current;
    const first = campMap?.properties[0];
    if (!map || !campMap || !first) return;
    let [w, s, e, n] = boundsOf(first.boundary);
    for (const p of campMap.properties) {
      const b = boundsOf(p.boundary);
      [w, s, e, n] = [Math.min(w, b[0]), Math.min(s, b[1]), Math.max(e, b[2]), Math.max(n, b[3])];
    }
    setFollow(false);
    map.fitBounds([w, s, e, n], { padding: 40, duration: 600 });
  };

  // How big each map is to save, for all the camp's properties together.
  const choiceMb = useMemo(() => {
    const out: Partial<Record<Base, number>> = {};
    for (const c of SAVE_CHOICES) {
      out[c.base] = (campMap?.properties ?? []).reduce(
        (mb, p) => mb + planDownload(p.boundary, { ...DEFAULT_LAYERS, lidarStyle, contours: 'off' }, DEFAULT_OFFLINE_RADIUS_M, phoneSkip([c.base])).estimatedMb,
        0,
      );
    }
    return out;
  }, [campMap, lidarStyle]);

  const plans = useMemo(
    () =>
      (campMap?.properties ?? []).map((p) => ({
        property: p,
        plan: planDownload(p.boundary, { ...DEFAULT_LAYERS, lidarStyle, contours: PHONE_CONTOURS ? '10' : 'off' }, DEFAULT_OFFLINE_RADIUS_M, phoneSkip(SAVED_BASES)),
      })),
    [campMap, PHONE_LAYERS],
  );

  useEffect(() => {
    if (sheet) void storageUsedMb().then(setUsedMb);
  }, [sheet, saving === null]);

  const save = async (id: string) => {
    const entry = plans.find((p) => p.property.id === id);
    if (!entry || saving) return;
    if (!navigator.onLine) return props.onMessage('Saving maps needs signal. Try on Wi-Fi before you head out.');
    const controller = new AbortController();
    abort.current = controller;
    const all = entry.plan.urls;
    setSaving({ id, done: 0, total: all.length });
    try {
      // First everything but the USGS close-ups, noting where Missouri's photos came back.
      const covered = new Set<string>();
      const first = all.filter((url) => !isUsgsCloseUp(url));
      const one = await runDownload(
        { urls: mixByServer(first) },
        (p) => setSaving({ id, done: p.done, total: all.length }),
        controller.signal,
        SAVE_AT_ONCE,
        async (url) => {
          if (!isMoCloseUp(url)) return saveTile(url);
          // A Missouri photo that doesn't come through isn't missing: the USGS one is saved instead.
          const tile = await saveTile(url).catch(() => null);
          if (tile?.type === 'image/jpeg') covered.add(bboxOf(url));
          return tile ?? { cached: false };
        },
      );
      if (controller.signal.aborted) return;
      // Then the USGS close-ups Missouri's photos don't cover.
      const rest = all.filter((url) => isUsgsCloseUp(url) && !covered.has(bboxOf(url)));
      const skipped = all.length - first.length - rest.length;
      const two = await runDownload(
        { urls: rest },
        (p) => setSaving({ id, done: first.length + skipped + p.done, total: all.length }),
        controller.signal,
        SAVE_AT_ONCE,
        saveTile,
      );
      if (controller.signal.aborted) return;
      const result = { total: one.total + two.total, failed: one.failed + two.failed };
      props.onData((d) => ({
        ...d,
        offlineMaps: { ...d.offlineMaps, [id]: { savedAt: new Date().toISOString(), tiles: result.total - result.failed, failed: result.failed, layers: PHONE_LAYERS } },
      }));
      props.onMessage(
        result.failed
          ? `${entry.property.name} saved, but ${result.failed} map squares didn't come through. Save again to fill them in.`
          : `${entry.property.name} saved. Its map works with no signal now.`,
      );
    } catch (error) {
      props.onMessage(error instanceof Error ? error.message : String(error));
    } finally {
      abort.current = null;
      setSaving(null);
    }
  };

  const removeAll = async () => {
    if (!confirm('Remove every saved map from this phone? Your pins and hunts stay.')) return;
    abort.current?.abort();
    await clearSavedTiles();
    props.onData((d) => ({ ...d, offlineMaps: {} }));
    setUsedMb(await storageUsedMb());
    props.onMessage('Saved maps removed.');
  };

  const startMove = (p: Picked) => {
    const map = mapRef.current;
    if (!map) return;
    setPicked(null);
    setTool(null);
    setFollow(false);
    setUsedGps(false);
    setMoving(p);
    setCenter({ lat: p.lat, lng: p.lng });
    map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 17), duration: 500 });
  };

  // Opened from the Stands tab: go to that stand, with its card up or ready to move it.
  const { openStand } = props;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !openStand) return;
    const { stand, how } = openStand;
    const type = campMap?.pins.find((p) => p.id === stand.id)?.type ?? 'stand';
    const pin: Picked = { id: stand.id, source: 'hub', type, name: stand.name, kind: pinTypeInfo(type, data.pinTypes).label, lat: stand.lat, lng: stand.lng };
    map.resize();
    centered.current = true;
    setFollow(false);
    setMoving(null);
    setTool(null);
    map.jumpTo({ center: [stand.lng, stand.lat], zoom: Math.max(map.getZoom(), 16) });
    if (how === 'move') startMove(pin);
    else setPicked(pin);
  }, [openStand?.n, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const snapToMe = () => {
    const map = mapRef.current;
    if (!map) return;
    if (!fix) return props.onMessage(props.gpsError ?? 'Finding GPS… step out from under heavy cover if it takes a while.');
    map.easeTo({ center: [fix.lng, fix.lat], duration: 400 });
    setUsedGps(true);
  };

  const saveMove = () => {
    const map = mapRef.current;
    if (!map || !moving) return;
    const { lat, lng } = map.getCenter();
    const at = new Date().toISOString();
    const accuracyM = usedGps && fix ? Math.round(fix.accuracyM) : null;
    if (moving.source === 'mine') {
      props.onData((d) => ({ ...d, pins: d.pins.map((p) => (p.id === moving.id ? { ...p, lat, lng, accuracyM, updatedAt: at } : p)) }));
      props.onMessage(`${moving.name} moved.`);
    } else {
      // The hub's pin moves once someone there says OK, keeping its name and history.
      // A second move before then just changes the spot already sent.
      props.onData((d) => {
        const pending = d.pins.find((p) => p.moveStandId === moving.id && !p.deletedAt && !d.handled[p.id]);
        if (pending) return { ...d, pins: d.pins.map((p) => (p.id === pending.id ? { ...p, lat, lng, accuracyM, updatedAt: at } : p)) };
        const request: FieldPin = {
          id: crypto.randomUUID(),
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
          lat,
          lng,
          accuracyM,
          type: moving.type,
          note: `New spot for ${moving.name}`,
          status: 'new',
          markerId: null,
          moveStandId: moving.id,
          loggedBy: d.camp?.hunter ?? null,
        };
        return { ...d, pins: [request, ...d.pins] };
      });
      props.onMessage(`New spot for ${moving.name} saved. ${data.camp ? 'It goes to the hub as soon as you have signal, and' : 'Send it from the Send tab; then'} the hub moves it once someone there says OK.`);
    }
    setMoving(null);
  };

  const movedBy = moving && center ? metersBetween([moving.lng, moving.lat], [center.lng, center.lat]) : 0;

  const pickedInfo = picked && fix ? `${yards(metersBetween([fix.lng, fix.lat], [picked.lng, picked.lat]))} ${compassPointOf(bearingDeg(fix, picked))} of you` : null;
  const savedCount = Object.keys(data.offlineMaps ?? {}).length;

  // The pin tapped: its own card, or above the wind bar while that shows.
  const pickedCard = picked && !tool && !moving && (
    <div className="fm-card">
      <div>
        <strong>{picked.name}</strong>
        <span className="muted">
          {picked.kind}
          {pickedInfo ? ` · ${pickedInfo}` : ''}
        </span>
        {todos.has(picked.id) && (
          <ul className="fm-card-todo">
            {phoneStandCards(data, picked.id)
              .cards.filter(isTodo)
              .slice(0, 3)
              .map((c) => (
                <li key={c.id}>
                  <Icon name="flag" size={14} /> {c.text}
                </li>
              ))}
          </ul>
        )}
        {windStand && <StandVerdict r={windStand} when={picks.sit?.id === 'now' ? 'next 4 hours' : (picks.sit?.label ?? '')} />}
        {!focusId && (
          <div className="fm-card-buttons">
            {data.stands.some((s) => s.id === picked.id) && (
              <button className="fm-move-button" onClick={() => props.onWind(true)}>
                Wind and thermals
              </button>
            )}
            <button className="fm-move-button plain" onClick={() => startMove(picked)}>
              Move
            </button>
          </div>
        )}
      </div>
      <button className="fm-close" onClick={() => setPicked(null)} aria-label="Close">
        <Icon name="close" size={18} />
      </button>
    </div>
  );

  return (
    <div
      className={`field-map${wind ? ' wind-on' : ''}`}
      style={{ ...(visible ? {} : { display: 'none' }), '--pin-scale': PIN_SCALE[pinSize], '--label-scale': TEXT_SCALE[textSize] } as CSSProperties}
    >
      <div ref={box} className="field-map-canvas" onClick={() => setPicked(null)} />

      <div className="fm-top">
        <div className="fm-picker" ref={pickerRef}>
          <div className="fm-bases">
            {PHONE_BASES.map((b) => {
              const on = pickedBase === b;
              const kinds = b === 'lidar' || b === 'satellite';
              return (
                <button
                  key={b}
                  className={on ? 'active' : ''}
                  aria-pressed={on}
                  aria-haspopup={kinds ? 'menu' : undefined}
                  aria-expanded={kinds ? on && kindsOpen : undefined}
                  onClick={() => {
                    // The map already showing: tapping it again opens its kinds.
                    if (on) return setKindsOpen(kinds && !kindsOpen);
                    setKindsOpen(false);
                    setPrefs({ base: b, ...(prefs.base === 'esri' ? { photoSource: 'esri' as const } : {}) });
                  }}
                >
                  {BASE_LABELS[b]}
                  {on && kinds && <i className={`fm-caret${kindsOpen ? ' open' : ''}`} aria-hidden />}
                </button>
              );
            })}
            {PHONE_CONTOURS && (
              <button className={contours ? 'active' : ''} onClick={() => setContours(!contours)}>
                Contours
              </button>
            )}
          </div>
          {kindsOpen && (pickedBase === 'lidar' || pickedBase === 'satellite') && (
            <div className="fm-kinds" role="menu" aria-label={pickedBase === 'lidar' ? 'How lidar is drawn' : 'Satellite photos from'}>
              {(pickedBase === 'lidar'
                ? LIDAR_CHOICES.map(([id, label]) => ({ id, label, on: lidarStyle === id, pick: () => setPrefs({ lidarStyle: id }) }))
                : PHOTO_CHOICES.map(([id, label]) => ({ id, label, on: photoSource === id, pick: () => setPrefs({ base: 'satellite', photoSource: id }) }))
              ).map(({ id, label, on, pick }) => (
                <button
                  key={id}
                  role="menuitemradio"
                  className={on ? 'active' : ''}
                  aria-checked={on}
                  onClick={() => {
                    pick();
                    setKindsOpen(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="fm-chips">
          <button className={`fm-chip${wind ? ' active' : ''}`} aria-pressed={wind} onClick={() => props.onWind(!wind)}>
            Wind
          </button>
          <button className="fm-chip active" onClick={() => setDisplay(true)}>
            Labels
          </button>
        </div>
      </div>

      {!online && !SAVED_BASES.includes(base) && (
        <div className="fm-note fm-note-top">
          {BASE_LABELS[base]} needs signal; it isn't saved on the phone. {SAVED_BASES.length ? `Switch to ${BASE_LABELS[SAVED_BASES[0]]} to see the saved map.` : ''}
        </div>
      )}

      <div className="fm-side">
        <button className={`fm-round${follow ? ' active' : ''}`} onClick={findMe} aria-label="Where am I">
          <Icon name="locate" size={22} />
        </button>
        {campMap && campMap.properties.length > 0 && (
          <button className="fm-round" onClick={showAll} aria-label="Show the whole property">
            <Icon name="map" size={22} />
          </button>
        )}
        {tileStoreAvailable && (
          <button className={`fm-round${savedCount ? ' saved' : ''}`} onClick={() => setSheet(true)} aria-label="Offline maps">
            <Icon name="download" size={22} />
          </button>
        )}
      </div>

      {!campMap && !tool && (
        <div className="fm-note">{data.camp ? 'Property lines show here once a partner opens the hub with this version.' : 'Join your camp (Camp tab) to see property lines, sections and pins.'}</div>
      )}

      {!wind && pickedCard}

      {moving && (
        <>
          <div className="fm-cross" aria-hidden>
            <span />
          </div>
          <div className="fm-move">
            <strong>Moving {moving.name}</strong>
            <span className="muted">
              {usedGps ? 'At your GPS spot' : 'Drag the map to put the cross on the new spot'}
              {movedBy >= 1 ? ` · ${yards(movedBy)} from where it is` : ''}
            </span>
            {moving.source === 'hub' && <span className="muted">The hub moves it once someone there says OK.</span>}
            <div className="fm-move-buttons">
              <button onClick={() => setMoving(null)}>Cancel</button>
              <button onClick={snapToMe}>Use my spot</button>
              <button className="primary" disabled={movedBy < 1} onClick={saveMove}>
                Save spot
              </button>
            </div>
          </div>
        </>
      )}

      {moving ? null : tool ? (
        <div className="fm-panel">
          <div className="fm-panel-head">
            <span className="fm-grip" />
            <button
              className="fm-close"
              onClick={() => {
                setTool(null);
                props.onPinSpot(null);
              }}
              aria-label="Back to the map"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          {props.gpsError && <p className="field-warn">{props.gpsError}</p>}
          {props.tools[tool]}
        </div>
      ) : (
        <div className="fm-bottom">
          {wind && pickedCard}
          {wind && <WindBar picks={picks} onClose={() => props.onWind(false)} />}
          {data.activeWalk && (
            <button className="fm-status" onClick={() => setTool('walk')}>
              <i /> {data.activeWalk.shape === 'area' ? 'Walking area' : 'Walking trail'} · {formatDistance(lineLengthM(data.activeWalk.points))} · tap to stop or see it
            </button>
          )}
          {!data.activeWalk && data.soilRun && (
            <button className="fm-status soil" onClick={() => setTool('soil')}>
              <i /> Soil test · {data.pins.filter((p) => p.soil?.runId === data.soilRun?.id).length} cores · tap to add a core
            </button>
          )}
          {addMenu && (
            <div className="fm-add-menu" role="menu">
              <button
                role="menuitem"
                className={data.activeWalk ? 'active' : ''}
                onClick={() => {
                  setAddMenu(false);
                  setTool('walk');
                }}
              >
                <Icon name="track" size={22} />
                <span>
                  <strong>{data.activeWalk ? 'Back to the walk' : 'Walk area'}</strong>
                  <small>Walk an edge or a trail; it draws as you go</small>
                </span>
              </button>
              <button
                role="menuitem"
                className={data.soilRun ? 'active' : ''}
                onClick={() => {
                  setAddMenu(false);
                  setTool('soil');
                }}
              >
                <Icon name="rock" size={22} />
                <span>
                  <strong>{data.soilRun ? 'Back to the soil test' : 'Soil test'}</strong>
                  <small>Mark where you take cores</small>
                </span>
              </button>
              <p className="fm-add-tip">Tip: press and hold on the map to drop a pin right there.</p>
            </div>
          )}
          <div className="fm-add">
            <button
              className="fm-add-main"
              onClick={() => {
                setAddMenu(false);
                props.onPinSpot(null);
                setTool('pin');
              }}
            >
              <Icon name="pin" size={20} />
              Drop pin
            </button>
            <button
              className={`fm-add-more${addMenu ? ' open' : ''}${data.activeWalk || data.soilRun ? ' busy' : ''}`}
              onClick={() => setAddMenu((v) => !v)}
              aria-expanded={addMenu}
              aria-haspopup="menu"
              aria-label="Walk area or soil test"
            >
              <svg viewBox="0 0 12 8" width="14" height="10" aria-hidden>
                <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {display && (
        <div className="fm-sheet-backdrop" onClick={() => setDisplay(false)}>
          <div className="fm-sheet fm-display" onClick={(e) => e.stopPropagation()}>
            <div className="fm-sheet-head">
              <h2>Labels and sizes</h2>
              <button className="fm-close" onClick={() => setDisplay(false)} aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </div>
            <h3>Quick</h3>
            <div className="fm-switch-list">
              {QUICK_TOGGLES.map(({ label, groups }) => (
                <SwitchRow
                  key={label}
                  label={label}
                  on={quickOn(prefs, groups)}
                  onToggle={() => {
                    setPicked(null);
                    setPrefs(toggleQuick(prefs, groups));
                  }}
                />
              ))}
            </div>
            <p className="hint">Each hides or shows a whole group. Turned back on, your own picks below are as you left them.</p>
            {pinKinds.length > 0 && (
              <>
                <h3>Pins</h3>
                <div className="fm-switch-list">
                  {pinKinds.map(({ type, info }) => {
                    const on = !allPinsHidden && !hiddenPins.includes(type);
                    return (
                      <SwitchRow
                        key={type}
                        label={info.label}
                        on={on}
                        dot={info.color}
                        onToggle={() => setPrefs(on ? { hiddenPins: [...hiddenPins, type] } : showOne(prefs, { pin: type }, pinKinds.map((k) => k.type)))}
                      />
                    );
                  })}
                </div>
              </>
            )}
            <h3>Lines and shapes</h3>
            <div className="fm-switch-list">
              {LINE_KINDS.map(({ kind, label }) => (
                <SwitchRow key={kind} label={label} on={lineOn(kind)} onToggle={() => setPrefs(lineOn(kind) ? { lineKinds: { ...prefs.lineKinds, [kind]: false } } : showOne(prefs, { line: kind }, []))} />
              ))}
            </div>
            <h3>Names</h3>
            <div className="fm-switch-list">
              {LABEL_KINDS.map(({ kind, label }) => (
                <SwitchRow key={kind} label={label} on={labelOn(kind)} onToggle={() => setPrefs(labelOn(kind) ? { labelKinds: { ...prefs.labelKinds, [kind]: false } } : showOne(prefs, { label: kind }, []))} />
              ))}
            </div>
            <h3>Sizes</h3>
            {(
              [
                ['Pins', 'pinSize', pinSize],
                ['Lines', 'lineSize', lineSize],
                ['Names', 'textSize', textSize],
              ] as const
            ).map(([title, key, now]) => (
              <div key={key} className="fm-size-row">
                <span>{title}</span>
                <div className="fm-sizes" role="radiogroup" aria-label={`${title} size`}>
                  {SIZES.map(({ size, label }) => (
                    <button key={size} role="radio" className={now === size ? 'active' : ''} aria-checked={now === size} onClick={() => setPrefs({ [key]: size })}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="hint">Kept on this phone.</p>
          </div>
        </div>
      )}

      {sheet && (
        <div className="fm-sheet-backdrop" onClick={() => setSheet(false)}>
          <div className="fm-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="fm-sheet-head">
              <h2>Offline maps</h2>
              <button className="fm-close" onClick={() => setSheet(false)} aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </div>
            <p className="hint">
              Save a property and its maps work with no signal, ¼ mile past the line. Pick which maps to save; the bigger ones take longer and more room.
              Esri photos need signal (Esri's can't be saved). Your GPS dot works without signal too.
            </p>
            <h3 className="fm-save-head">Maps to save</h3>
            <ul className="fm-save-choices">
              {SAVE_CHOICES.map((c) => {
                const on = SAVED_BASES.includes(c.base);
                const last = on && SAVED_BASES.length === 1;
                const mb = choiceMb[c.base];
                return (
                  <li key={c.base}>
                    <button
                      className={`fm-save-choice${on ? ' on' : ''}`}
                      aria-pressed={on}
                      disabled={last}
                      title={last ? 'Keep at least one map to save' : undefined}
                      onClick={() => setPrefs({ saveExtras: { ...extras, [c.key]: !on } })}
                    >
                      <span className="fm-save-check" aria-hidden>
                        {on ? '✓' : ''}
                      </span>
                      <span className="fm-save-text">
                        <strong>{c.label}</strong>
                        <span className="muted">{c.detail}</span>
                      </span>
                      <span className="fm-save-size">{mb !== undefined && campMap?.properties.length ? `~${Math.max(1, Math.round(mb))} MB` : ''}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {campMap && campMap.properties.length > 1 && <p className="hint">Sizes are for all {campMap.properties.length} properties together.</p>}
            {plans.length === 0 && <p className="hint">No properties from the hub yet.</p>}
            {plans.map(({ property, plan }) => {
              const saved = data.offlineMaps?.[property.id];
              const busy = saving?.id === property.id;
              return (
                <div key={property.id} className="fm-offline-row">
                  <div>
                    <strong>{property.name}</strong>
                    <span className="muted">
                      {busy
                        ? `Saving… ${Math.round((saving.done / Math.max(1, saving.total)) * 100)}%`
                        : saved
                          ? `Saved ${new Date(saved.savedAt).toLocaleDateString()}${saved.failed ? ` · ${saved.failed} missing` : ''}${saved.layers !== PHONE_LAYERS ? ` · save again for new maps (about ${Math.max(1, Math.round(plan.estimatedMb))} MB)` : ''}`
                          : plan.tooBig
                            ? 'Too big to save on a phone'
                            : `About ${Math.max(1, Math.round(plan.estimatedMb))} MB`}
                    </span>
                  </div>
                  {busy ? (
                    <button onClick={() => abort.current?.abort()}>Stop</button>
                  ) : (
                    <button className="primary" disabled={!!saving || plan.tooBig} onClick={() => void save(property.id)}>
                      {saved ? 'Update' : 'Save'}
                    </button>
                  )}
                </div>
              );
            })}
            <div className="fm-sheet-foot">
              <span className="muted">{usedMb !== null ? `Using about ${Math.round(usedMb)} MB on this phone` : ''}</span>
              {savedCount > 0 && <button onClick={() => void removeAll()}>Remove saved maps</button>}
            </div>
            <p className="hint">On iPhone, add this page to your Home Screen so Safari keeps the saved maps.</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default MapTab;
