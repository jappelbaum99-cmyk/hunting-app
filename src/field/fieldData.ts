// What the phone keeps: its own pins and hunt reports, plus the stands sent
// over from the hub. Stored in the phone browser, so it all works with no signal.
import type { CampBoard, CampPlot } from '@/lib/actionBoard';
import type { CampMap } from '@/lib/campMap';
import type { CampWeather } from '@/lib/station';
import type { SoilRun } from '@/field/SoilTab';
import type { CampLink, CompassPoint, CustomPinType, FieldNote, FieldPin, FieldTrack, HuntReport } from '@/types/models';

export interface FieldStand {
  id: string;
  name: string;
  lat: number;
  lng: number;
  goodWinds: CompassPoint[];
  // The section it's in, else the property.
  place?: string | null;
}

// Phone map: names and lines you can turn on and off, and how big things draw.
export type MapLabelKind = 'properties' | 'sections' | 'areas' | 'trails' | 'stands' | 'pins' | 'small';
export type MapLineKind = 'property' | 'section' | 'area' | 'trail';
// Smaller, Standard ('small', the default) and Larger ('medium'). 'large' is
// from before and shows as Larger.
export type MapSize = 'smaller' | 'small' | 'medium' | 'large';

export type PhoneLidarStyle = 'stretch' | 'shade' | 'relief';

export type MapGroup = 'pins' | 'land' | 'trails' | 'names';

export interface FieldData {
  pins: FieldPin[];
  reports: HuntReport[];
  stands: FieldStand[];
  standsUpdatedAt: string | null;
  // The report being logged right now, if any.
  activeReportId: string | null;
  // The camp this phone sends hunts and pins to, if it joined one.
  camp: CampLink | null;
  // The version (updatedAt) of each pin and hunt the camp has, by id.
  sent: Record<string, string>;
  // The camp's hunts as last seen (everyone's), kept for viewing with no signal.
  campHunts: HuntReport[];
  // Pin types the hub added in Settings, shared through the camp.
  pinTypes: CustomPinType[];
  // What the hub did with this phone's pins and walks: id -> 'added' or 'dismissed'.
  handled: Record<string, 'added' | 'dismissed'>;
  // Walks saved on this phone, and the one being recorded right now.
  tracks: FieldTrack[];
  activeWalk: { id: string; startedAt: string; points: [number, number][]; shape?: 'line' | 'area' } | null;
  // Notes the hub doesn't have yet, and the food plots as last seen.
  notes: FieldNote[];
  plots: CampPlot[];
  // The camp's Action Board as last seen (read only; cards are checked off by note).
  campBoard?: CampBoard | null;
  // The camp's weather station as last seen, from a hub connected to it.
  campWeather?: CampWeather | null;
  // Where this phone can read the station itself, any time it has signal.
  weatherUrl?: string | null;
  // The soil sampling run going on now (Soil tab).
  soilRun?: SoilRun | null;
  // The camp map from the hub (Map tab), as last seen.
  map?: CampMap | null;
  // The Map tab's picked map and whether names show.
  mapView?: {
    // 'esri' only from a version that had it as its own map: now Satellite from Esri.
    base?: 'topo' | 'satellite' | 'esri' | 'lidar' | 'infrared';
    // Where Satellite's photos come from (missing = USGS).
    photoSource?: 'usgs' | 'esri';
    // How Lidar is drawn: the USGS picture, or on the phone (sharp, micro-relief).
    lidarStyle?: PhoneLidarStyle;
    // Which maps a property's offline save keeps (topo unless turned off).
    saveExtras?: { topo?: boolean; photos?: boolean; lidar?: boolean };
    // Older all-or-nothing labels switch; each kind below wins once picked.
    labels?: boolean;
    // Which names show, and which lines draw, by kind (missing = the default).
    labelKinds?: Partial<Record<MapLabelKind, boolean>>;
    lineKinds?: Partial<Record<MapLineKind, boolean>>;
    pinSize?: MapSize;
    lineSize?: MapSize;
    textSize?: MapSize;
    // Whole groups hidden with the quick switches, over the top of the choices here.
    groupsOff?: MapGroup[];
    // Pin types turned off on the map (rubs, scrapes...), by type id.
    hiddenPins?: string[];
  };
  // Properties whose map tiles are saved on this phone, by property id.
  offlineMaps?: Record<string, { savedAt: string; tiles: number; failed: number; layers: string }>;
}

const KEY = 'hunting-hub-field';

export function loadFieldData(): FieldData {
  const empty: FieldData = { pins: [], reports: [], stands: [], standsUpdatedAt: null, activeReportId: null, camp: null, sent: {}, campHunts: [], pinTypes: [], handled: {}, tracks: [], activeWalk: null, notes: [], plots: [] };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    // Older versions kept a copy of the Action Board here; it's campBoard now.
    const { board: _board, ...saved } = JSON.parse(raw) as Partial<FieldData> & { board?: unknown };
    return { ...empty, ...saved };
  } catch {
    return empty;
  }
}

export function saveFieldData(data: FieldData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked: nothing useful to do on a phone in the woods.
  }
}

// Files passed between the phone and the hub.
export const PHONE_FILE_KIND = 'hunting-hub-phone';
export const STANDS_FILE_KIND = 'hunting-hub-stands';

export interface PhoneFile {
  kind: typeof PHONE_FILE_KIND;
  version: 1;
  exportedAt: string;
  pins: FieldPin[];
  reports: HuntReport[];
  // Walks (missing in older files).
  tracks?: FieldTrack[];
  // Notes (missing in older files).
  notes?: FieldNote[];
}

export interface StandsFile {
  kind: typeof STANDS_FILE_KIND;
  version: 1;
  exportedAt: string;
  stands: FieldStand[];
}

export function appleMapsUrl(stand: Pick<FieldStand, 'lat' | 'lng' | 'name'>): string {
  // Apple Maps opens at the spot with a dropped pin named after the stand.
  return `https://maps.apple.com/?ll=${stand.lat},${stand.lng}&q=${encodeURIComponent(stand.name)}`;
}

// Saves a JSON file: the share sheet on phones (AirDrop, Mail, Files...),
// otherwise a normal download.
export async function shareJsonFile(fileName: string, data: unknown): Promise<'shared' | 'downloaded'> {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const file = new File([blob], fileName, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') throw error;
      // Fall back to a download below.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
