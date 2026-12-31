import type { Position } from 'geojson';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { AlignPanel, completePoints } from '@/components/AlignPanel';
import { DrawBar, EditBar, LineEditBar } from '@/components/DrawBar';
import { ForecastPanel } from '@/components/ForecastPanel';
import { WeatherPanel } from '@/components/WeatherPanel';
import { StandTestPanel, type StandTestStep } from '@/components/StandTestPanel';
import type { Moment } from '@/lib/standTest';
import { ConfirmHost } from '@/components/ConfirmDialog';
import { GettingStarted } from '@/components/GettingStarted';
import { MapMenu } from '@/components/MapMenu';
import { LayerPanel } from '@/components/LayerPanel';
import { PosterEditor } from '@/components/PosterEditor';
import { SoilTestWindow, type SoilWindowPick } from '@/components/SoilTestWindow';
import { fieldAroundSpots } from '@/lib/soil';
import booleanIntersects from '@turf/boolean-intersects';
import { MapToolbar } from '@/components/MapToolbar';
import { AreaPlansPanel } from '@/components/AreaPlansPanel';
import { SettingsPanel } from '@/components/SettingsPanel';
import { ActionBoardPanel } from '@/components/ActionBoardPanel';
import { ComingUpList, comingUpRows } from '@/components/SchedulesPanel';
import { packCampBoard } from '@/lib/actionBoard';
import { schedulePlaces as placesWithWork } from '@/lib/schedules';
import { todoCounts } from '@/lib/standCards';
import { HuntLogPanel } from '@/components/HuntLogPanel';
import { isLive } from '@/lib/huntStats';
import { LandManagementPanel } from '@/components/LandManagementPanel';
import { FoodPlotWindow } from '@/components/FoodPlotWindow';
import { SummaryPanel } from '@/components/SummaryPanel';
import { CameraView } from '@/components/CameraView';
import { Sidebar, SIDEBAR_WIDTH, WIDE_SIDEBAR_WIDTH } from '@/components/Sidebar';
import { newRecordFields, useHubData, type Collection } from '@/data/HubDataProvider';
import { addHarvest, newHarvest } from '@/lib/harvests';
import { useHubCamp } from '@/data/useHubCamp';
import { usePartnerSync } from '@/data/usePartnerSync';
import { useAutoOffline } from '@/map/useAutoOffline';
import { isDesktop } from '@/data/storage';
import { useForecast } from '@/data/useForecast';
import { STATION_STALE_MS, stationPin, stationPressure, stationTeaser, withSpot } from '@/lib/station';
import { localForecast, nearStation, tempContest } from '@/lib/stationCompare';
import { publishWeatherAddress } from '@/lib/camp';
import { useModelWeather } from '@/data/useModelWeather';
import { useStation } from '@/data/useStation';
import { useTempestForecast } from '@/data/useTempestForecast';
import { camerasFor, daylightBucks, FORECAST_USES_LOCAL_DATA, summarizeCameras } from '@/lib/deerActivity';
import { useImageUrls } from '@/data/useImageUrls';
import { countShared } from '@/lib/partnerSync';
import { isHuntingSpot, isPlotType, pinTypeInfo, pinTypeList } from '@/lib/featureTypes';
import { bearingAndMeters, offsetPosition, placeName, propertyContaining } from '@/lib/geo';
import { lineBounds, metersBetween, TRAIL_KINDS, trailParts, trailTypeStyle } from '@/lib/trails';
import { overlayCorners } from '@/lib/georef';
import { huntPosition, MAX_YARDS } from '@/lib/reports';
import { newPlan, placeOfPlan, type PlanPlace } from '@/lib/plans';
import { sitsFor, type StandRating } from '@/lib/standRating';
import { type SitSummary } from '@/lib/sitRating';
import { areaTypeInfo, areaTypeList, propertyColor } from '@/lib/styles';
import { buildCampMap, packCampMap } from '@/lib/campMap';
import { UpdateBanner, useUpdateCheck } from '@/components/UpdateBanner';
import { DEFAULT_LAYERS, type MapLayersState } from '@/map/layers';
import { MapView, STAND_TEST_DEER, type AlignMarker, type MapViewHandle, type OverlayView } from '@/map/MapView';
import type { HuntReport, Sighting, MapArea, MapMarker, MarkerType, PosterSettings, HubSettings, Selection } from '@/types/models';
import { forecastLocation, standPicks } from '@/app/standPicks';
import { landTeasers, sidebarTeasers } from '@/app/sidebarTeasers';
import { useBackgroundJobs } from '@/app/useBackgroundJobs';
import { SelectionDetail } from '@/app/SelectionDetail';
import { mapViews, SAME_SPOT_M } from '@/app/mapViews';
import { cardActions } from '@/app/cardActions';
import { useMapFiles } from '@/app/useMapFiles';
import { usePhoneIntake } from '@/app/usePhoneIntake';
import { cornersPolygon, useImageAlign } from '@/app/useImageAlign';
import { nextName, type Mode } from '@/app/mode';
import { useShapeEditing } from '@/app/useShapeEditing';
import { useTrailTools } from '@/app/useTrailTools';



// Where to get the weather: the chosen property, else the first one, else the
// middle of the stands, else Salem.
// Stands and blinds: the pins you hunt from.

const SIDEBAR_WIDTH_KEY = 'hunting-hub-sidebar-width';
// The width for the wide views (Hunt Forecast, Action Board), kept apart.
const WIDE_WIDTH_KEY = 'hunting-hub-wide-sidebar-width';

function loadSidebarWidth(key = SIDEBAR_WIDTH_KEY, fallback = SIDEBAR_WIDTH.default): number {
  try {
    const saved = Number(localStorage.getItem(key));
    if (saved >= SIDEBAR_WIDTH.min && saved <= SIDEBAR_WIDTH.max) return saved;
  } catch {
    // Not saved, or storage is blocked: use the default.
  }
  return fallback;
}

function saveSidebarWidth(width: number, key = SIDEBAR_WIDTH_KEY) {
  try {
    localStorage.setItem(key, String(width));
  } catch {
    // Only a convenience.
  }
}

// Edit shape › the "Line up with…" menu's groups.
const OUTLINE_GROUP = 'The whole outline';
const TRAIL_GROUP = 'Follow a trail';

export function App() {
  const hub = useHubData();
  const update = useUpdateCheck();
  // Properties, sections and areas, for filing trail camera photos by place.
  const photoPlaces = useMemo(() => ({ properties: hub.properties, sections: hub.sections, areas: hub.areas }), [hub.properties, hub.sections, hub.areas]);
  // Stands, blinds, platforms, and custom pin types marked as hunting locations.
  const isStandMarker = (m: MapMarker) => isHuntingSpot(m.type, hub.settings.customPinTypes);
  const mapRef = useRef<MapViewHandle>(null);
  const [layers, setLayers] = useState<MapLayersState>(DEFAULT_LAYERS);
  // The Soil Tests window is open, showing this test first (or its own pick).
  const [soilWindow, setSoilWindow] = useState<{ initial: SoilWindowPick | null } | null>(null);
  // Land Management › Food Plots, opened on a plot (or the first).
  const [foodPlotWindow, setFoodPlotWindow] = useState<{ initialId: string | null } | null>(null);
  // The poster editor is open, framed on what the map showed when it opened.
  const [posterBounds, setPosterBounds] = useState<[number, number, number, number] | null>(null);
  // The editor saves its layout as it goes; this keeps the rest of the settings current.
  const latestSettings = useRef({ settings: null as HubSettings | null, save: null as ((s: HubSettings) => void) | null });
  latestSettings.current = { settings: hub.settings, save: hub.saveSettings };
  const savePoster = useCallback((poster: PosterSettings) => {
    const { settings, save } = latestSettings.current;
    if (settings && save) save({ ...settings, poster });
  }, []);
  // What the poster draws. Saving the poster's own layout doesn't count as a change.
  const lookKey = JSON.stringify({ ...hub.settings, poster: null, camp: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const posterSettings = useMemo(() => hub.settings, [lookKey]);
  const posterData = useMemo(
    () => ({ properties: hub.properties, sections: hub.sections, areas: hub.areas, trails: hub.trails, markers: hub.markers, settings: posterSettings }),
    [hub.properties, hub.sections, hub.areas, hub.trails, hub.markers, posterSettings],
  );
  const [mode, setMode] = useState<Mode>({ kind: 'browse' });
  const [selection, setSelection] = useState<Selection | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The sidebar's width, dragged from its edge (remembered on this PC).
  const [sidebarWidth, setSidebarWidth] = useState(() => loadSidebarWidth());
  const [wideWidth, setWideWidth] = useState(() => loadSidebarWidth(WIDE_WIDTH_KEY, WIDE_SIDEBAR_WIDTH));
  // Forecast rating groups whose stands show scent cones on the map.
  const [coneGroups, setConeGroups] = useState<StandRating[]>([]);
  // Thermal scent paths on the map (Hunt Forecast), and a tick bumped when
  // lidar elevation around the stands has loaded, so paths get drawn.
  const [showThermals, setShowThermals] = useState(true);
  const [elevationTick, setElevationTick] = useState(0);
  const [dataPath, setDataPath] = useState<string | null>(null);
  const imageUrls = useImageUrls(hub.overlays);
  const [forecastOpen, setForecastOpen] = useState(false);
  // The family's own weather station.
  const [weatherOpen, setWeatherOpen] = useState(false);
  const rawStation = useStation(weatherOpen);
  const stationSpots = hub.settings.stationSpots;
  const stationInfo = useMemo(() => withSpot(rawStation.info, stationSpots), [rawStation.info, stationSpots]);
  const station = { ...rawStation, info: stationInfo };
  const [stationUnlocked, setStationUnlocked] = useState(false);
  // Locks again when the Weather tab closes.
  useEffect(() => {
    if (!weatherOpen) setStationUnlocked(false);
  }, [weatherOpen]);
  const moveStation = (at: Position | null) => {
    if (!stationInfo) return;
    const { [stationInfo.stationId]: _was, ...others } = hub.settings.stationSpots ?? {};
    hub.saveSettings({ ...hub.settings, stationSpots: at ? { ...others, [stationInfo.stationId]: { lng: at[0], lat: at[1] } } : others });
  };
  const stationPlace = {
    known: typeof stationInfo?.lat === 'number',
    moved: !!stationInfo && !!stationSpots?.[stationInfo.stationId],
    unlocked: stationUnlocked,
    onUnlock: (on: boolean) => {
      setStationUnlocked(on);
      if (!on) return;
      let at: [number, number] | null = typeof stationInfo?.lat === 'number' && typeof stationInfo.lng === 'number' ? [stationInfo.lng, stationInfo.lat] : null;
      if (!at) {
        // Tempest doesn't say where it is: start it in the middle of the map.
        const b = mapRef.current?.getBounds();
        if (!b) return;
        at = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        moveStation(at);
      }
      mapRef.current?.flyTo(at[0], at[1]);
    },
    onReset: () => {
      moveStation(null);
      setStationUnlocked(false);
    },
  };
  // Testing a stand spot from the Hunt Forecast: placing the spot, drawing the
  // deer's way, then the results; and the moment of a past sit shown on the map.
  // standId: testing a stand or blind you already have (its deer way is saved on it).
  const [standTest, setStandTest] = useState<{ step: StandTestStep; spot: [number, number] | null; route: [number, number][]; standId: string | null } | null>(null);
  // Scores from tests run this session, by stand id.
  const [standScores, setStandScores] = useState<Record<string, { score: number; grade: string }>>({});
  const [testMoment, setTestMoment] = useState<Moment | null>(null);
  useEffect(() => {
    if (!forecastOpen) setStandTest(null);
  }, [forecastOpen]);
  const testing = forecastOpen ? standTest : null;
  // Settings shows in the sidebar over the lists (and over the forecast, if open).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The Choose Map panel (map layers).
  const [layersOpen, setLayersOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  // Land Management (soil tests and the land tools to come).
  const [landOpen, setLandOpen] = useState(false);
  // Hunt Log: hunt reports and harvest reports.
  const [huntsOpen, setHuntsOpen] = useState(false);
  // The pin unlocked to be moved. It locks again once it's no longer selected.
  const [unlockedPinId, setUnlockedPinId] = useState<string | null>(null);
  // Trail Cameras: open, hidden while a new camera is pinned, and that camera once pinned.
  const [camerasOpen, setCamerasOpen] = useState(false);
  const [cameraPinName, setCameraPinName] = useState<string | null>(null);
  const [newCameraId, setNewCameraId] = useState<string | null>(null);
  const [cameraFocus, setCameraFocus] = useState<string | null>(null);
  // null = rate stands for all properties.
  const [forecastPropertyId, setForecastPropertyId] = useState<string | null>(null);
  // null = now.
  const [forecastTime, setForecastTime] = useState<number | null>(null);
  // The plan open in a section's panel.
  // The plan shown in the detail panel; it stays open only while its section or area is selected.
  const [openPlan, setOpenPlan] = useState<{ place: PlanPlace; planId: string } | null>(null);
  // Land Management › Area Plans.
  const [plansOpen, setPlansOpen] = useState(false);
  // One sidebar view at a time: opening one closes the rest.
  type SideView = 'summary' | 'board' | 'hunts' | 'land' | 'forecast' | 'weather';
  const closeSideViews = () => {
    setSummaryOpen(false);
    setBoardOpen(false);
    setLandOpen(false);
    setPlansOpen(false);
    setHuntsOpen(false);
    setPickingHarvestHunt(false);
    setForecastOpen(false);
    setWeatherOpen(false);
    setForecastTime(null);
    setForecastSitId('now');
  };
  const openSideView = (view: SideView) => {
    if (mode.kind === 'align') return;
    closeSideViews();
    setSettingsOpen(false);
    if (view === 'summary') setSummaryOpen(true);
    if (view === 'board') setBoardOpen(true);
    if (view === 'hunts') setHuntsOpen(true);
    if (view === 'land') setLandOpen(true);
    if (view === 'forecast') setForecastOpen(true);
    if (view === 'weather') setWeatherOpen(true);
  };
  // Report id -> weather lookup state ('loading' or an error message).
  const [weatherStatus, setWeatherStatus] = useState<Record<string, string>>({});
  // The picked sit ('now', '2026-11-02-am', ...), or null for a single picked hour.
  const [forecastSitId, setForecastSitId] = useState<string | null>('now');
  // Hunt times changed by hand in Stand picks, by sit id (for this session).
  const [sitTimes, setSitTimes] = useState<Record<string, { start: number; end: number }>>({});
  const forecastProperty = hub.properties.find((p) => p.id === forecastPropertyId) ?? null;
  const [forecastState, refreshForecast] = useForecast(
    forecastLocation(forecastProperty, hub.properties, hub.markers),
    forecastOpen,
  );
  // Trail camera deer visits for the activity score, recounted when photos, pins or the property change.
  // The public weather at the station, to hold its readings against. Kept up even
  // with Weather closed, so the record of how the forecasts did has no gaps.
  const model = useModelWeather(station.info, true);
  const tempestForecast = useTempestForecast(station.info?.stationId ?? null, model.forecast);
  const [forecastLng, forecastLat] = forecastLocation(forecastProperty, hub.properties, hub.markers);
  const stationNearby = nearStation(station.info, forecastLng, forecastLat);
  // Tempest's temperatures take over once they've proven closer than the corrected public ones.
  const contest = useMemo(() => (model.forecast ? tempContest(tempestForecast.log, station.hours, model.forecast, Date.now()) : null), [tempestForecast.log, model.forecast, station.hours]);
  const provenTempest = contest?.useTempest ? tempestForecast.forecast : null;
  const localWeather = useMemo(
    () => (stationNearby && forecastState.status === 'ready' && model.forecast ? localForecast(forecastState.forecast, station.hours, model.forecast, Date.now(), provenTempest) : null),
    [stationNearby, forecastState, model.forecast, station.hours, provenTempest],
  );
  // The Hunt Forecast shows the temperatures its score goes by once they're Tempest's.
  const shownForecast = useMemo(() => {
    if (!localWeather?.tempestTemps || forecastState.status !== 'ready') return forecastState;
    const temps = new Map(localWeather.hours.map((h) => [h.time, h.tempF]));
    return { ...forecastState, forecast: { ...forecastState.forecast, hours: forecastState.forecast.hours.map((h) => ({ ...h, tempF: temps.get(h.time) ?? h.tempF })) } };
  }, [localWeather, forecastState]);
  const cameraSummary = useMemo(
    () => summarizeCameras(hub.photos, camerasFor(hub.markers, forecastPropertyId), Date.now()),
    [hub.photos, hub.markers, forecastPropertyId],
  );

  useEffect(() => {
    window.hub?.dataPath().then(setDataPath).catch(() => undefined);
  }, []);

  // Drawing new shapes and reshaping saved ones.
  const {
    draftPoints, setDraftPoints, editRings, setEditRings, stretch, setStretch, linkCorners, setLinkCorners, lastCut, setLastCut, editHistory, setEditHistory, cancelMode, linkedCorners, cornerMoved, startEdit, editLine, finishEdit, nearTrails, cutTargetsFor, pickCorner, clickShapesWhileEditing, followTrailEdge, undoEdit, startMode, draftSticksOut, finishDrawing
  } = useShapeEditing({ hub, mode, setMode, setSelection, setNotice });


  // Phone pins and walks already added to the map or dismissed here.
  const campHandled: Record<string, 'added' | 'dismissed'> = {};
  for (const p of hub.allData?.fieldPins ?? []) if (p.status !== 'new') campHandled[p.id] = p.status;
  for (const t of hub.allData?.fieldTracks ?? []) if (t.status !== 'new') campHandled[t.id] = t.status;
  // Phone notes the hub has taken in, onto the board or into a food plot's log.
  for (const i of hub.allData?.actionItems ?? []) if (i.source === 'phone') campHandled[i.id] = i.deletedAt ? 'dismissed' : 'added';
  for (const a of hub.allData?.areas ?? []) for (const e of a.log ?? []) if (e.fromPhone) campHandled[e.id] = 'added';
  const campPlots = hub.areas
    .filter((a) => isPlotType(a.type, areaTypeInfo(a.type, hub.settings).label))
    .map((a) => ({ id: a.id, name: a.name, planted: a.planted ?? null }));

  // Camp sync: hunts and pins arrive from phones, and stands go out to them.
  const campStands = (hub.allData?.markers ?? []).filter(isStandMarker).map((m) => ({
    id: m.id,
    name: m.name,
    lat: m.lat,
    lng: m.lng,
    goodWinds: m.goodWinds,
    place: placeName(hub.properties, hub.sections, [m.lng, m.lat]),
    updatedAt: m.updatedAt,
    deletedAt: m.deletedAt,
  }));
  // The map the camp's phones draw: boundaries, sections, areas, trails and pins.
  const campMapText = useMemo(
    () => packCampMap(buildCampMap({ properties: hub.properties, sections: hub.sections, areas: hub.areas, trails: hub.trails, markers: hub.markers }, hub.settings)),
    [hub.properties, hub.sections, hub.areas, hub.trails, hub.markers, hub.settings],
  );
  // The Action Board every phone in camp sees: cards, then scheduled work and dated plans coming up.
  const campBoardText = useMemo(() => {
    const coming = comingUpRows(placesWithWork(hub), hub.plans, hub.actionItems, hub.settings.scheduleOrder).map((r) => ({ title: r.title, place: r.placeName, when: r.when }));
    return packCampBoard(hub.actionItems, coming);
  }, [hub.actionItems, hub.areas, hub.sections, hub.markers, hub.plans, hub.settings.scheduleOrder]);
  // Stands with something to do get a flag on the map and in the sidebar.
  const standTodos = useMemo(() => todoCounts(hub.actionItems), [hub.actionItems]);
  const camp = useHubCamp(hub.settings.camp ?? null, campStands, ({ reports, pins, tracks, notes }) => {
    const before = new Set(
      [...(hub.allData?.reports ?? []), ...(hub.allData?.fieldPins ?? []), ...(hub.allData?.fieldTracks ?? []), ...(hub.allData?.actionItems ?? []), ...(hub.allData?.areas ?? []).flatMap((a) => a.log ?? [])].map((r) => r.id),
    );
    const freshHunts = reports.filter((r) => !before.has(r.id));
    const freshPins = pins.filter((p) => !before.has(p.id));
    const freshWalks = tracks.filter((t) => !before.has(t.id));
    // Check-offs never become records of their own, so they're counted as they're applied.
    const freshNotes = notes.filter((n) => !before.has(n.id) && !n.deletedAt && !n.done);
    const { checked } = bringInFromPhones(reports, pins, tracks, notes);
    const checkedNotes = checked.map((c) => c.note);
    if (freshHunts.length + freshPins.length + freshWalks.length + freshNotes.length + checkedNotes.length === 0) return;
    const who = [...new Set([...freshHunts, ...freshPins, ...freshWalks, ...freshNotes, ...checkedNotes].map((r) => r.loggedBy).filter(Boolean))].join(', ');
    const parts = [
      freshHunts.length ? `${freshHunts.length} hunt${freshHunts.length === 1 ? '' : 's'}` : '',
      freshPins.length ? `${freshPins.length} pin${freshPins.length === 1 ? '' : 's'}` : '',
      freshWalks.length ? `${freshWalks.length} walk${freshWalks.length === 1 ? '' : 's'}` : '',
      freshNotes.length ? `${freshNotes.length} note${freshNotes.length === 1 ? '' : 's'}` : '',
      checkedNotes.length ? `${checkedNotes.length} board card${checkedNotes.length === 1 ? '' : 's'} checked off` : '',
    ].filter(Boolean);
    setNotice(`New from camp: ${parts.join(' and ')}${who ? ` from ${who}` : ''}.`);
  }, hub.settings.customPinTypes, campHandled, campPlots, hub.loaded ? campMapText : null, hub.loaded ? campBoardText : null, station);

  // Every property's maps kept saved on this PC in the background (desktop app).
  const autoOffline = useAutoOffline({ properties: hub.properties, layers, enabled: hub.settings.offlineAuto !== false, radiusM: hub.settings.offlineRadiusM });

  // The map, plans, logs and board shared with the camp's other partners.
  const partnerSync = usePartnerSync({
    camp: hub.settings.camp ?? null,
    manager: camp.manager,
    data: hub.allData,
    pinTypes: hub.settings.customPinTypes,
    areaTypes: hub.settings.customAreaTypes,
    mergeRecords: hub.mergeRecords,
    patchCamp: hub.patchCamp,
    onNotice: setNotice,
  });

  useEffect(() => {
    if (selection?.kind !== 'marker' || selection.id !== unlockedPinId) setUnlockedPinId(null);
  }, [selection, unlockedPinId]);

  // Jobs that run on their own: due schedules, doe photo cleanup, lidar for thermals.
  useBackgroundJobs({ hub, onNotice: setNotice, wantThermals: forecastOpen || selection?.kind === 'marker', onElevation: () => setElevationTick((n) => n + 1) });



  // Combine, split, join and delete part of a trail, with Undo.
  const { lastCombine, combineTrails, pickOnTrail, confirmJoin, clickTrailWhileEditing, undoLineEdit, saveLineEdit, backToLineEdit } = useTrailTools({ hub, mode, setMode, setSelection, setNotice, draftPoints, setDraftPoints, editRings, setEditRings, editHistory, setEditHistory, cancelMode, editLine, undoEdit });


  // A harvest always goes on a hunt: the one it was taken on, picked in the Hunt
  // Log, or a new hunt made for it.
  const [pickingHarvestHunt, setPickingHarvestHunt] = useState(false);
  const logHarvest = () => {
    if (mode.kind === 'align') return;
    openSideView('hunts');
    setPickingHarvestHunt(true);
  };
  const addHarvestTo = (reportId: string) => {
    const report = hub.reports.find((r) => r.id === reportId);
    if (!report) return;
    hub.saveReport(addHarvest(report, newHarvest(report, { hunter: report.loggedBy ?? hub.settings.camp?.hunter ?? null })));
    setPickingHarvestHunt(false);
    cancelMode();
    setSelection({ kind: 'report', id: report.id });
    zoomTo({ kind: 'report', id: report.id });
  };

  const startReport = (standId: string | null, withHarvest = false) => {
    const stand = hub.markers.find((m) => m.id === standId) ?? null;
    const base: HuntReport = {
      ...newRecordFields(),
      standId: stand?.id ?? null,
      propertyId: stand?.propertyId ?? null,
      start: new Date().toISOString(),
      end: null,
      weather: null,
      sightings: [],
      notes: null,
      source: 'hub',
    };
    const report = withHarvest ? addHarvest(base, newHarvest(base, { hunter: hub.settings.camp?.hunter ?? null })) : base;
    hub.saveReport(report);
    setPickingHarvestHunt(false);
    cancelMode();
    setSelection({ kind: 'report', id: report.id });
    void fillWeather(report);
  };

  // Drawing a sighting on the map: where it was first seen, the closest it got, then
  // where it went. `position` null is Skip. Spots are kept as distance and
  // direction from the stand (like the phone's); the exact spot only when there's
  // no stand or it's past MAX_YARDS.
  const placeSightingStep = (position: Position | null) => {
    if (mode.kind !== 'placeSighting') return;
    const report = hub.reports.find((r) => r.id === mode.reportId);
    const sighting = report?.sightings.find((s) => s.id === mode.sightingId);
    if (!report || !sighting) {
      cancelMode();
      return;
    }
    const clicked: [number, number] | null = position ? [position[0], position[1]] : null;
    const stand = huntPosition(report, hub.markers);
    const fromStand = (p: [number, number]) => {
      if (!stand) return null;
      const { bearingDeg, meters } = bearingAndMeters(stand, p);
      const yards = Math.max(1, Math.round(meters / 0.9144));
      return yards <= MAX_YARDS ? { bearingDeg: Math.round(bearingDeg), yards } : null;
    };
    const atOf = (w: { bearingDeg: number; yards: number }) => (stand ? offsetPosition(stand[0], stand[1], w.bearingDeg, w.yards * 0.9144) : null);
    const save = (patch: Partial<Sighting>) =>
      hub.saveReport({ ...report, sightings: report.sightings.map((s) => (s.id === sighting.id ? { ...s, ...patch } : s)) });
    const way = (a: [number, number] | null, b: [number, number] | null) => (a && b ? (Math.round(bearingAndMeters(a, b).bearingDeg / 45) * 45) % 360 : null);
    const finish = () => {
      cancelMode();
      setSelection({ kind: 'report', id: mode.reportId });
    };
    if (mode.step === 'from') {
      save({ cameFrom: clicked ? fromStand(clicked) : null, wentTo: null });
      setMode({ ...mode, step: 'in' });
      return;
    }
    if (mode.step === 'in') {
      if (!clicked) return;
      const spot = fromStand(clicked);
      save(spot ? { fromStand: spot, lat: null, lng: null } : { lng: clicked[0], lat: clicked[1], fromStand: null });
      setMode({ ...mode, step: 'out' });
      return;
    }
    // Where it went, and the way it was heading: closest to went, or first seen to closest.
    const seen: [number, number] | null = sighting.lat !== null && sighting.lng !== null ? [sighting.lng, sighting.lat] : sighting.fromStand ? atOf(sighting.fromStand) : stand;
    const came = sighting.cameFrom ? atOf(sighting.cameFrom) : null;
    const went = clicked && sighting.lat === null ? fromStand(clicked) : null;
    save({ wentTo: went, headingDeg: clicked ? way(seen, clicked) : came ? way(came, seen) : sighting.headingDeg });
    finish();
  };

  const handleMapClick = (position: Position) => {
    if (testing && testing.step !== 'ready') {
      const p: [number, number] = [position[0], position[1]];
      // A new spot isn't the stand any more.
      setStandTest(testing.step === 'spot' ? { ...testing, spot: p, standId: null, step: testing.route.length >= 2 ? 'ready' : 'route' } : { ...testing, route: [...testing.route, p] });
      return;
    }
    if (mode.kind === 'trailPick') {
      pickOnTrail(mode.id, mode.action, position);
      return;
    }
    if (mode.kind === 'placeSighting') {
      placeSightingStep(position);
      return;
    }
    if (mode.kind === 'align' && alignDraft) {
      const waiting = alignDraft.points.findIndex((p) => p.map === null);
      if (waiting === -1) {
        setNotice('Click a spot on the image first, then the same spot on the map.');
        return;
      }
      const points = [...alignDraft.points];
      points[waiting] = { ...points[waiting], map: [position[0], position[1]] };
      setAlignDraft({ ...alignDraft, points });
    } else if (mode.kind === 'draw') {
      setDraftPoints((points) => [...points, position]);
    } else if (mode.kind === 'place') {
      const record = placeMarkerAt(mode.markerType, position, cameraPinName);
      cancelMode();
      if (cameraPinName) {
        // Back to the photo import with the new camera picked.
        setCameraPinName(null);
        setNewCameraId(record.id);
      } else {
        setSelection({ kind: 'marker', id: record.id });
      }
    }
  };

  // A new pin of this type at this spot, named like the others ("Stand 3").
  const placeMarkerAt = (type: MarkerType, position: Position, name: string | null = null) => {
    const record: MapMarker = {
      ...newRecordFields(),
      propertyId: propertyContaining(hub.properties, position)?.id ?? null,
      type,
      name: name ?? nextName(pinTypeInfo(type, hub.settings.customPinTypes).label, hub.markers),
      lng: position[0],
      lat: position[1],
      notes: null,
      goodWinds: [],
    };
    hub.saveMarker(record);
    return record;
  };

  // The map's right-click menu, and where it opened.
  const [mapMenu, setMapMenu] = useState<{ position: Position; at: { x: number; y: number } } | null>(null);

  const handleMarkerMoved = (id: string, position: Position) => {
    const marker = hub.markers.find((m) => m.id === id);
    if (!marker) return;
    hub.saveMarker({
      ...marker,
      lng: position[0],
      lat: position[1],
      propertyId: propertyContaining(hub.properties, position)?.id ?? null,
    });
  };


  const zoomTo = (target: Selection) => {
    if (target.kind === 'report') {
      const report = hub.reports.find((r) => r.id === target.id);
      if (report) {
        const [lng, lat] = reportLocation(report);
        mapRef.current?.flyTo(lng, lat);
      }
      return;
    }
    if (target.kind === 'marker') {
      const m = hub.markers.find((r) => r.id === target.id);
      if (m) mapRef.current?.flyTo(m.lng, m.lat);
    } else if (target.kind === 'trail') {
      const t = hub.trails.find((r) => r.id === target.id);
      if (t) {
        const [w, s, e, n] = lineBounds({ type: 'LineString', coordinates: trailParts(t).flat() });
        mapRef.current?.fitTo({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
      }
    } else if (target.kind === 'overlay') {
      const o = hub.overlays.find((r) => r.id === target.id);
      const corners = o && overlayCorners(o.controlPoints, o.imageWidth, o.imageHeight);
      if (corners) mapRef.current?.fitTo(cornersPolygon(corners));
    } else {
      const geometry =
        target.kind === 'property'
          ? hub.properties.find((r) => r.id === target.id)?.boundary
          : target.kind === 'section'
            ? hub.sections.find((r) => r.id === target.id)?.geometry
            : hub.areas.find((r) => r.id === target.id)?.geometry;
      if (geometry) mapRef.current?.fitTo(geometry);
    }
  };

  // Keyboard shortcuts for drawing.
  // Escape with nothing being drawn: the selection goes first, then whatever
  // the sidebar has open (Settings, a stand test, Area Plans, then the view).
  const closeTopView = useRef(() => undefined as void);
  closeTopView.current = () => {
    if (selection) setSelection(null);
    else if (settingsOpen) setSettingsOpen(false);
    else if (forecastOpen && standTest) setStandTest(null);
    else if (landOpen && plansOpen) setPlansOpen(false);
    else closeSideViews();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      // Lining up an image takes real work, so only its Cancel button ends it.
      if (mode.kind === 'align') return;
      if (event.key === 'Escape') {
        if (mode.kind === 'edit' && stretch) {
          setStretch(null);
          setNotice(null);
        } else if (mode.kind === 'trailPick') backToLineEdit();
        else if (mode.kind !== 'browse') cancelMode();
        else closeTopView.current();
      } else if (mode.kind === 'trailPick' && event.key === 'Enter') {
        confirmJoin();
      } else if (mode.kind === 'edit' && event.key === 'Enter') {
        finishEdit();
      } else if (mode.kind === 'edit' && event.key === 'z' && event.ctrlKey) {
        event.preventDefault();
        if (mode.target === 'trail') undoLineEdit();
        else undoEdit();
      } else if (mode.kind === 'draw' && event.key === 'Enter') {
        finishDrawing();
      } else if (mode.kind === 'draw' && (event.key === 'Backspace' || (event.key === 'z' && event.ctrlKey))) {
        event.preventDefault();
        setDraftPoints((points) => points.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, cancelMode, finishDrawing, finishEdit, undoEdit, undoLineEdit, backToLineEdit, confirmJoin, stretch]);

  useEffect(() => {
    if (cameraPinName !== null && mode.kind === 'browse') setCameraPinName(null);
  }, [mode, cameraPinName]);


  // A button on the message, like Undo; it shows only with the message it came with.
  const [noticeAction, setNoticeAction] = useState<{ text: string; label: string; run(): void } | null>(null);
  const offerUndo = (collection: Collection, id: string, name: string) => {
    const text = `Deleted ${name || 'it'}.`;
    setNotice(text);
    // Undo puts it back and selects it again.
    const kinds: Partial<Record<Collection, Selection['kind']>> = { markers: 'marker', areas: 'area', sections: 'section', trails: 'trail', properties: 'property', overlays: 'overlay', reports: 'report' };
    const kind = kinds[collection];
    setNoticeAction({
      text,
      label: 'Undo',
      run: () => {
        hub.restoreRecord(collection, id);
        if (kind) setSelection({ kind, id } as Selection);
      },
    });
  };
  const hasAction = !!notice && noticeAction?.text === notice;
  useEffect(() => {
    if (!notice) return;
    // Longer when there's something to press.
    const timer = setTimeout(() => setNotice(null), hasAction ? 10000 : 6000);
    return () => clearTimeout(timer);
  }, [notice, hasAction]);

  // Lining up a map image.
  const { alignDraft, setAlignDraft, startAlignNew, savingAlign, saveAlign, endAlign, startRealign } = useImageAlign({ setSelection, setMode, setNotice, imageUrls, mapRef, hub });
  // Hunts, pins, walks, notes and soil samples from the phones.
  const { bringInFromPhones, fillWeather, reportLocation, handleFieldTrack, handleFieldPin, importPhone } = usePhoneIntake({ hub, station: station.info, setWeatherStatus, setNotice, mapRef, setSelection, zoomTo, changeCard: (card) => changeCard(card) });
  // Map files in and out.
  const { exportMap, importMap, sendStandsToPhone, handleImport } = useMapFiles({ hub, setNotice, mapRef, isStandMarker, setSelection });
  // Stand ratings through the picked sit, kept until the sit or the data changes
  // (the slider moving through the sit doesn't redo them).
  const sitRatingCache = useRef<{ key: string; inputs: unknown[]; value: Record<string, SitSummary> } | null>(null);

  if (hub.loadError) {
    return <div className="fatal">Could not read your hub data: {hub.loadError}</div>;
  }

  if (!hub.loaded) return <div className="fatal">Loading…</div>;

  const propertyName = (id: string | null) => hub.properties.find((p) => p.id === id)?.name ?? null;
  let draftColor = '#ffffff';
  let modeTitle = '';
  if (mode.kind === 'placeSighting') {
    modeTitle = mode.step === 'from' ? 'where you first saw it' : mode.step === 'in' ? 'closest it got' : 'way it went';
  } else if (mode.kind === 'place') {
    modeTitle = pinTypeInfo(mode.markerType, hub.settings.customPinTypes).label.toLowerCase();
  } else if (mode.kind === 'draw' && mode.target === 'property') {
    [draftColor, modeTitle] = [propertyColor(null, hub.settings), 'property line'];
  } else if (mode.kind === 'draw' && mode.target === 'section') {
    [draftColor, modeTitle] = ['#f7efe6', 'section'];
  } else if (mode.kind === 'draw' && mode.target === 'trail') {
    [draftColor, modeTitle] = [trailTypeStyle(mode.trailKind, hub.settings.trailStyles).color, TRAIL_KINDS[mode.trailKind].label.toLowerCase()];
  } else if (mode.kind === 'draw') {
    const info = areaTypeInfo(mode.areaType, hub.settings);
    [draftColor, modeTitle] = [info.color, info.label.toLowerCase()];
  }

  // Saved images, with the one being lined up swapped for its live preview.
  const overlayViews: OverlayView[] = [];
  for (const o of hub.overlays) {
    if (!o.visible || o.id === alignDraft?.overlayId) continue;
    const url = imageUrls[o.fileName];
    const corners = overlayCorners(o.controlPoints, o.imageWidth, o.imageHeight);
    if (url && corners) overlayViews.push({ id: o.id, url, corners, opacity: o.opacity });
  }
  const alignMarkers: AlignMarker[] = [];
  if (alignDraft) {
    const corners = overlayCorners(completePoints(alignDraft.points), alignDraft.width, alignDraft.height);
    if (corners) overlayViews.push({ id: alignDraft.overlayId, url: alignDraft.url, corners, opacity: alignDraft.opacity });
    alignDraft.points.forEach((p, index) => {
      if (p.map) alignMarkers.push({ index, position: p.map });
    });
  }

  // Stand picks for the chosen sit (or now), from each stand's good winds.
  const now = Date.now();
  // What the station reads, where it speaks for the property the forecast is for.
  const measured = stationNearby && station.info && station.now && now - station.now.time < STATION_STALE_MS ? { name: station.info.name, reading: station.now, hours: station.hours, pressure: stationPressure(station.now, station.hours) } : null;
  const { forecast, ratingHour, thermal, forecastSits, ratedStands, standRatings, coneStands, activity, opportunities, forecastTeaser, bestSits } = standPicks({
    hub, forecastState, forecastProperty, forecastPropertyId, forecastTime, forecastSitId, forecastOpen, sitTimes, elevationTick, sitRatingCache, selection, coneGroups, cameraSummary, now, localForecast: localWeather,
  });

  const { cameraTeaser, summaryTeaser, schedulePlaces, comingUp, huntTeaser, boardTeaser, campNudge } = sidebarTeasers(hub, camp);

  // A new plan for a section or area, opened in the detail panel.
  const addPlan = (place: PlanPlace, kind: Parameters<typeof newPlan>[1]) => {
    const plan = newPlan(place, kind, newRecordFields());
    hub.savePlan(plan);
    openPlanOnMap(plan);
  };
  // Shows a plan: selects its section or area, zooms there and opens the plan.
  const openPlanOnMap = (plan: Parameters<typeof placeOfPlan>[0]) => {
    const place = placeOfPlan(plan);
    if (!place) return;
    const next: Selection = { kind: place.kind, id: place.id };
    setSelection(next);
    zoomTo(next);
    setOpenPlan({ place, planId: plan.id });
  };
  const openPlanCount = hub.plans.filter((p) => !p.deletedAt && p.status !== 'done' && placeOfPlan(p)).length;
  const plansTeaser = openPlanCount === 0 ? 'Burn, timber and habitat plans' : `${openPlanCount} open plan${openPlanCount === 1 ? '' : 's'}`;


  const { foodPlots, foodPlotTeaser, soilTeaser, soilWaiting, soilDone } = landTeasers(hub, landOpen);

  // Action Board cards and new stands from them.
  const { makeTestedStand, changeCard, deleteCard, makeStandFromCard, addWorkCard, addStandCard } = cardActions({ hub, setSelection, zoomTo, testing, forecastPropertyId, setStandTest });
  // Opens the stand tester on a stand or blind you have, with its saved deer way if any.
  const testExistingStand = (m: MapMarker) => {
    const route = m.deerRoute ?? [];
    setStandTest({ step: route.length >= 2 ? 'ready' : 'route', spot: [m.lng, m.lat], route, standId: m.id });
    zoomTo({ kind: 'marker', id: m.id });
  };
  const testedStand = testing?.standId ? hub.markers.find((m) => m.id === testing.standId) ?? null : null;

  const forecastView = forecastOpen && testing ? (
    <StandTestPanel
      step={testing.step}
      spot={testing.spot}
      route={testing.route}
      stand={testedStand ? { name: testedStand.name, goodWinds: testedStand.goodWinds } : null}
      stands={hub.markers
        .filter((m) => isStandMarker(m) && (!forecastProperty || m.propertyId === forecastProperty.id))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
        .map((m) => ({ id: m.id, name: m.name, hasRoute: (m.deerRoute?.length ?? 0) >= 2, score: standScores[m.id] ?? null }))}
      onPickStand={(id) => {
        const m = hub.markers.find((x) => x.id === id);
        if (m) testExistingStand(m);
      }}
      onPlaceSpot={() => setStandTest({ ...testing, step: 'spot', standId: null })}
      onDrawRoute={() => setStandTest({ ...testing, step: 'route', route: [] })}
      onUndoPoint={() => setStandTest({ ...testing, route: testing.route.slice(0, -1) })}
      onFinishRoute={() => {
        // A stand keeps its deer way, so its test can run again later.
        if (testedStand) hub.saveMarker({ ...testedStand, deerRoute: testing.route });
        setStandTest({ ...testing, step: testing.spot ? 'ready' : 'spot' });
      }}
      onShow={setTestMoment}
      onResult={(score, grade) => {
        if (testing.standId) setStandScores((s) => ({ ...s, [testing.standId!]: { score, grade } }));
      }}
      onMakeStand={makeTestedStand}
      onSetGoodWinds={(goodWinds) => testedStand && hub.saveMarker({ ...testedStand, goodWinds })}
      onClose={() => setStandTest(null)}
    />
  ) : forecastOpen ? (
    <ForecastPanel
      onTestStand={() => {
        setSelection(null);
        setStandTest({ step: 'spot', spot: null, route: [], standId: null });
      }}
      state={shownForecast}
      tempest={localWeather?.tempestTemps ? contest : null}
      place={(forecastProperty ?? hub.properties[0]) ? `the middle of ${(forecastProperty ?? hub.properties[0]).name}` : hub.markers.length ? 'the middle of your pins' : 'the middle of the map'}
      measured={measured}
      properties={hub.properties}
      propertyId={forecastPropertyId}
      sits={forecastSits}
      activity={activity}
      opportunities={opportunities}
      bestSits={bestSits}
      evidence={forecast && FORECAST_USES_LOCAL_DATA ? { daylightBucks: daylightBucks(cameraSummary, forecast, now), newest: cameraSummary.newest, taggedOnly: cameraSummary.taggedOnly } : null}
      rutPeak={hub.settings.rutPeak}
      onRutPeakChange={(rutPeak) => hub.saveSettings({ ...hub.settings, rutPeak })}
      sitId={forecastSitId}
      selectedTime={forecastTime ?? now}
      ratedStands={ratedStands}
      coneGroups={coneGroups}
      // A clicked stand shows only its own cone, so asking for others lets go of it.
      onToggleCones={(group) => {
        setConeGroups((g) => (g.includes(group) ? g.filter((x) => x !== group) : [...g, group]));
        setSelection(null);
      }}
      onSetConeGroups={(groups) => {
        setConeGroups(groups);
        setSelection(null);
      }}
      thermal={thermal}
      showThermals={showThermals}
      onToggleThermals={() => setShowThermals((v) => !v)}
      onPropertyChange={setForecastPropertyId}
      onSitChange={(sit) => {
        setForecastSitId(sit.id);
        setForecastTime(sit.peak);
      }}
      onTimeChange={setForecastTime}
      sitTimesChanged={!!forecastSitId && !!sitTimes[forecastSitId]}
      onSitTimes={(start, end) => {
        if (!forecastSitId) return;
        setSitTimes((t) => ({ ...t, [forecastSitId]: { start, end } }));
        setForecastTime((t) => Math.min(end, Math.max(start, t ?? start)));
      }}
      onSitTimesReset={() => {
        if (!forecastSitId) return;
        setSitTimes(({ [forecastSitId]: _drop, ...rest }) => rest);
        const sit = forecast ? sitsFor(forecast, now).find((s) => s.id === forecastSitId) : undefined;
        if (sit) setForecastTime((t) => Math.min(sit.end, Math.max(sit.start, t ?? sit.peak)));
      }}
      onHourPick={(time) => {
        setForecastSitId(null);
        setForecastTime(time);
      }}
      onPickStand={(id) => {
        setSelection({ kind: 'marker', id });
        zoomTo({ kind: 'marker', id });
      }}
      onRefresh={refreshForecast}
      onClose={() => {
        setForecastOpen(false);
        setForecastTime(null);
        setForecastSitId('now');
      }}
    />
  ) : null;

  // Detail panel actions.
  const placeSighting = (record: HuntReport, sightingId: string) => {
    // Show the deer on the map while it's drawn.
    setLayers((l) => (l.sightings ? l : { ...l, sightings: true }));
    const at = huntPosition(record, hub.markers);
    if (at) mapRef.current?.flyTo(at[0], at[1]);
    setMode({ kind: 'placeSighting', reportId: record.id, sightingId, step: 'from' });
  };
  const cutOutOfNeighbors = (record: MapArea) => {
    const cuts = cutTargetsFor(record);
    if (!cuts.length) return;
    setLastCut({ areaId: record.id, before: cuts.map((c) => c.area) });
    for (const { area, geometry } of cuts) hub.saveArea({ ...area, geometry });
    setNotice(`Cut ${record.name || 'this area'} out of ${cuts.map((c) => c.area.name || 'an area').join(', ')}. They now butt up to it.`);
  };
  const undoCut = () => {
    if (!lastCut) return;
    for (const area of lastCut.before) hub.saveArea(area);
    setLastCut(null);
    setNotice('Put back as they were.');
  };
  const testStand = (record: MapMarker) => {
    openSideView('forecast');
    setSelection(null);
    testExistingStand(record);
  };
  const openCamera = (id: string | null) => {
    setCameraFocus(id);
    setCamerasOpen(true);
  };
  // A new spot kept for good: a hunting location there, with every hunt from that spot moved onto it.
  const makeStandFromSpot = (report: HuntReport, type: MarkerType) => {
    if (!report.spot) return;
    const at: [number, number] = [report.spot.lng, report.spot.lat];
    const info = pinTypeInfo(type, hub.settings.customPinTypes);
    const atSpot = hub.reports.filter((r) => r.spot && !r.standId && metersBetween([r.spot.lng, r.spot.lat], at) < SAME_SPOT_M);
    const named = report.spot.name ?? atSpot.find((r) => r.spot?.name)?.spot?.name ?? null;
    const marker: MapMarker = {
      ...newRecordFields(),
      propertyId: propertyContaining(hub.properties, at)?.id ?? null,
      type,
      name: named ?? nextName(info.label, hub.markers),
      lng: at[0],
      lat: at[1],
      notes: null,
      goodWinds: [],
    };
    hub.saveMarker(marker);
    for (const r of atSpot) {
      hub.saveReport({ ...r, standId: marker.id, propertyId: r.propertyId ?? marker.propertyId, updatedAt: new Date().toISOString() });
    }
    setSelection({ kind: 'marker', id: marker.id });
    setNotice(`${marker.name} added to Hunting Locations.`);
  };

  // Deer sightings, hunt spots, snap lines and the shape being reshaped.
  const { editing, editColor, snapRings, sightingViews, huntSpotViews, editTitle } = mapViews({ layers, hub, mode });
  // While a line is being edited its menu at the bottom is the only one.
  const editingLine = (mode.kind === 'edit' && mode.target === 'trail') || mode.kind === 'trailPick';
  // Hunt Forecast, Weather and the Action Board get the wider sidebar.
  const wideView = !settingsOpen && (forecastOpen || weatherOpen || boardOpen);
  const shownWidth = wideView ? Math.min(wideWidth, Math.round(window.innerWidth * 0.6)) : sidebarWidth;
  const appClass = `app${selection && !editingLine ? ' has-detail' : ''}${alignDraft ? ' has-align' : ''}`;
  return (
    <div className={appClass} style={{ '--sidebar-width': `${shownWidth}px` } as CSSProperties}>
      <Sidebar
        standTodos={standTodos}
        properties={hub.properties}
        sections={hub.sections}
        plans={hub.plans}
        reports={hub.reports}
        newFieldPins={hub.fieldPins.filter((p) => p.status === 'new')}
        newFieldTracks={hub.fieldTracks.filter((t) => t.status === 'new')}
        onFieldTrack={handleFieldTrack}
        trails={hub.trails}
        width={shownWidth}
        defaultWidth={wideView ? WIDE_SIDEBAR_WIDTH : SIDEBAR_WIDTH.default}
        onResize={wideView ? setWideWidth : setSidebarWidth}
        onResizeEnd={(w) => saveSidebarWidth(w, wideView ? WIDE_WIDTH_KEY : SIDEBAR_WIDTH_KEY)}
        camp={hub.settings.camp ?? null}
        campError={camp.error ?? partnerSync.error}
        campNudge={campNudge}
        onExportMap={() => void exportMap(null)}
        onImportMap={(file) => void importMap(file)}
        onMakePoster={() => setPosterBounds(mapRef.current?.getBounds() ?? [-91.54, 37.64, -91.53, 37.65])}
        onFieldPin={handleFieldPin}
        areas={hub.areas}
        markers={hub.markers}
        overlays={hub.overlays}
        selection={selection}
        dataPath={isDesktop ? dataPath : null}
        view={
          settingsOpen ? (
            <SettingsPanel
              settings={hub.settings}
              onChange={hub.saveSettings}
              onClose={() => setSettingsOpen(false)}
              onImportPhone={(file) => void importPhone(file)}
              onSendStands={sendStandsToPhone}
              update={update}
              autoOffline={autoOffline}
              onOpenMapLayers={() => {
                setSettingsOpen(false);
                setLayersOpen(true);
              }}
              campPartners={{ manager: camp.manager, uid: camp.uid, info: camp.info, counts: countShared(hub.allData ?? {}), syncError: partnerSync.error, waiting: partnerSync.waiting }}
            />
          ) : summaryOpen ? (
            <SummaryPanel
              properties={hub.properties}
              areas={hub.areas}
              markers={hub.markers}
              trails={hub.trails}
              sections={hub.sections}
              reports={hub.reports}
              photos={hub.photos}
              settings={hub.settings}
              onPickStand={(id) => {
                setSelection({ kind: 'marker', id });
                zoomTo({ kind: 'marker', id });
              }}
              onPickReport={(id) => setSelection({ kind: 'report', id })}
              onLogHarvest={logHarvest}
              onDrawProperty={() => {
                closeSideViews();
                startMode({ kind: 'draw', target: 'property' });
              }}
              onPickSection={(id) => {
                setSelection({ kind: 'section', id });
                zoomTo({ kind: 'section', id });
              }}
              onPickArea={(id) => {
                setSelection({ kind: 'area', id });
                zoomTo({ kind: 'area', id });
              }}
              onClose={() => setSummaryOpen(false)}
            />
          ) : boardOpen ? (
            <ActionBoardPanel
              items={hub.actionItems}
              stands={hub.markers.filter(isStandMarker).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))}
              onAdd={(kind, text, standId) =>
                hub.saveActionItem({
                  ...newRecordFields(),
                  kind,
                  text,
                  status: 'idea',
                  lat: null,
                  lng: null,
                  loggedBy: hub.settings.camp?.hunter ?? null,
                  propertyId: hub.markers.find((m) => m.id === standId)?.propertyId ?? null,
                  source: 'hub',
                  markerId: null,
                  standId,
                })
              }
              onChange={changeCard}
              onDelete={(id) => {
                const card = hub.actionItems.find((i) => i.id === id);
                deleteCard(id);
                // A skipped schedule card comes back on its own; a plain card can be put back.
                if (card && !(card.schedule && card.status !== 'done')) offerUndo('actionItems', id, 'the card');
              }}
              onOpenPlace={(item) => {
                if (!item.schedule) return;
                const next: Selection = { kind: item.schedule.placeKind, id: item.schedule.placeId };
                setSelection(next);
                zoomTo(next);
              }}
              onShow={(item) => {
                if (item.lng !== null && item.lat !== null) mapRef.current?.flyTo(item.lng, item.lat);
              }}
              onMakeStand={makeStandFromCard}
              onOpenStand={(id) => {
                setSelection({ kind: 'marker', id });
                zoomTo({ kind: 'marker', id });
              }}
              comingUpCount={comingUp.length}
              comingUp={
                <ComingUpList
                  items={hub.actionItems}
                  places={schedulePlaces}
                  plans={hub.plans}
                  order={hub.settings.scheduleOrder}
                  onOrderChange={(scheduleOrder) => hub.saveSettings({ ...hub.settings, scheduleOrder })}
                  onSaveSchedules={(place, schedules) => {
                    const area = place.kind === 'area' ? hub.areas.find((a) => a.id === place.id) : undefined;
                    const section = place.kind === 'section' ? hub.sections.find((s) => s.id === place.id) : undefined;
                    if (area) hub.saveArea({ ...area, schedules });
                    if (section) hub.saveSection({ ...section, schedules });
                    const stand = place.kind === 'marker' ? hub.markers.find((m) => m.id === place.id) : undefined;
                    if (stand) hub.saveMarker({ ...stand, schedules });
                  }}
                  onSavePlan={hub.savePlan}
                  onRemovePlan={hub.deletePlan}
                  onOpenPlace={(place) => {
                    const next: Selection = { kind: place.kind, id: place.id };
                    setSelection(next);
                    zoomTo(next);
                  }}
                />
              }
              closed={hub.settings.boardClosed ?? ['done']}
              onClosedChange={(boardClosed) => hub.saveSettings({ ...hub.settings, boardClosed })}
              onClose={() => setBoardOpen(false)}
            />
          ) : huntsOpen ? (
            <HuntLogPanel
              reports={hub.reports}
              markers={hub.markers}
              selectedId={selection?.kind === 'report' ? selection.id : null}
              onPick={(id) => {
                if (mode.kind === 'align') return;
                cancelMode();
                setSelection({ kind: 'report', id });
                zoomTo({ kind: 'report', id });
              }}
              onLogHunt={() => startReport(selection?.kind === 'marker' && hub.markers.some((m) => m.id === selection.id && isStandMarker(m)) ? selection.id : null)}
              picking={pickingHarvestHunt}
              onPicking={setPickingHarvestHunt}
              onAddHarvestTo={addHarvestTo}
              onNewHuntWithHarvest={() => startReport(selection?.kind === 'marker' && hub.markers.some((m) => m.id === selection.id && isStandMarker(m)) ? selection.id : null, true)}
              onClose={() => {
                setPickingHarvestHunt(false);
                setHuntsOpen(false);
              }}
            />
          ) : landOpen && plansOpen ? (
            <AreaPlansPanel
              sections={hub.sections}
              areas={hub.areas}
              plans={hub.plans}
              onAddPlan={addPlan}
              onOpenPlan={openPlanOnMap}
              onClose={() => setPlansOpen(false)}
            />
          ) : landOpen ? (
            <LandManagementPanel
              foodPlotTeaser={foodPlotTeaser}
              onOpenFoodPlots={() => setFoodPlotWindow({ initialId: null })}
              soilTeaser={soilTeaser}
              onOpenSoilTests={() => setSoilWindow({ initial: null })}
              plansTeaser={plansTeaser}
              onOpenPlans={() => setPlansOpen(true)}
              onClose={() => setLandOpen(false)}
            />
          ) : weatherOpen ? (
            <WeatherPanel station={station} place={stationPlace} now={now} model={model} tempest={tempestForecast} phones={{ address: camp.info?.weatherUrl ?? null, save: camp.manager && hub.settings.camp ? (address) => publishWeatherAddress(hub.settings.camp!, address) : null }} onClose={() => setWeatherOpen(false)} />
          ) : (
            forecastView
          )
        }
        settings={hub.settings}
        forecastTeaser={forecastTeaser}
        cameraTeaser={cameraTeaser}
        onOpenCameras={() => {
          if (mode.kind === 'align') return;
          setCameraFocus(null);
          setCamerasOpen(true);
        }}
        summaryTeaser={summaryTeaser}
        onOpenSummary={() => openSideView('summary')}
        boardTeaser={boardTeaser}
        onOpenBoard={() => openSideView('board')}
        huntTeaser={huntTeaser}
        huntLive={hub.reports.some((r) => isLive(r))}
        onOpenHunts={() => openSideView('hunts')}
        landTeaser={soilWaiting + soilDone === 0 ? 'Soil tests and area plans' : `Soil tests: ${soilTeaser}`}
        onOpenLand={() => openSideView('land')}
        onOpenForecast={() => openSideView('forecast')}
        weatherTeaser={stationTeaser(station.info, station.now, now, station.hours)}
        onOpenWeather={() => openSideView('weather')}
        onOpenSettings={() => setSettingsOpen(!settingsOpen)}
        shortcuts={[
          { label: 'Hunt Forecast', words: 'wind weather stand picks best sits thermals scent', open: () => openSideView('forecast') },
          { label: 'Weather', words: 'tempest station temperature rain wind gusts pressure humidity history', open: () => openSideView('weather') },
          { label: 'Test a stand spot', words: 'forecast new stand try spot', open: () => {
            openSideView('forecast');
            setStandTest({ step: 'spot', spot: null, route: [], standId: null });
          } },
          { label: 'Action Board', words: 'todo to do ideas work cards notes', open: () => openSideView('board') },
          { label: 'Schedules', words: 'coming up board burn plant mow calendar', open: () => openSideView('board') },
          { label: 'Trail Cameras', words: 'photos pictures sd card bucks deer tags', open: () => openCamera(null) },
          { label: 'Hunt Log', words: 'hunts reports sits log', open: () => openSideView('hunts') },
          { label: 'Log a harvest', words: 'kill buck doe harvest tag', open: logHarvest },
          { label: 'Property Summary', words: 'acres totals stats overview', open: () => openSideView('summary') },
          { label: 'Land Management', words: 'land habitat', open: () => openSideView('land') },
          { label: 'Food Plots', words: 'plot plant crop clover seed rotation', open: () => setFoodPlotWindow({ initialId: null }) },
          { label: 'Soil Tests', words: 'soil lime ph fertilizer sample', open: () => setSoilWindow({ initial: null }) },
          { label: 'Area Plans', words: 'burn timber habitat plan', open: () => {
            openSideView('land');
            setPlansOpen(true);
          } },
          { label: 'Choose Map', words: 'layers map satellite topo lidar contours slope 3d labels pins esri', open: () => setLayersOpen(true) },
          { label: 'Settings', words: 'backup backups recently deleted restore camp sync phone looks colors snapping', open: () => {
            closeSideViews();
            setSettingsOpen(true);
          } },
        ]}
        onShowDataFolder={window.hub ? () => void window.hub?.showDataFolder() : null}
        onPick={(next) => {
          if (mode.kind === 'align') return;
          cancelMode();
          setSelection(next);
          zoomTo(next);
        }}
      />

      <main className="map-area">
        <MapView
          ref={mapRef}
          layers={layers}
          // The shape being edited is drawn only as its edit copy, so the old line doesn't linger.
          properties={hub.properties.filter((p) => p.id !== editing?.id)}
          areas={hub.areas.filter((x) => x.id !== editing?.id)}
          markers={hub.markers}
          sections={hub.sections.filter((x) => x.id !== editing?.id)}
          trails={hub.trails.filter((t) => t.id !== editing?.id)}
          fieldTracks={hub.fieldTracks.filter((t) => t.status === 'new')}
          draftLine={testing?.step === 'route' || (mode.kind === 'draw' && mode.target === 'trail')}
          editShape={editRings && mode.kind === 'edit' ? { rings: editRings, closed: mode.target !== 'trail', color: editColor, picked: stretch ? { ring: stretch.ring, indexes: stretch.picks } : null, linked: linkedCorners(mode.target, mode.id, editRings) } : null}
          onCornerMoved={cornerMoved}
          onPickCorner={pickCorner}
          onEditClickShapes={clickShapesWhileEditing}
          onEditBegin={() => editRings && setEditHistory((h) => [...h, editRings])}
          onEditRings={setEditRings}
          onEditClickTrails={clickTrailWhileEditing}
          joiningTrailId={mode.kind === 'trailPick' ? (mode.otherId ?? null) : null}
          settings={hub.settings}
          snapRings={snapRings}
          snapPx={hub.settings.snapping.enabled ? hub.settings.snapping.distancePx : 0}
          overlays={overlayViews}
          alignMarkers={alignMarkers}
          standRatings={standRatings}
          standTodos={standTodos}
          unlockedPinId={unlockedPinId}
          scentCones={
            testing
              ? testMoment && testing.step === 'ready'
                ? [{ id: 'stand-test', rating: testMoment.verdict === 'clean' ? 'good' : testMoment.verdict === 'swirl' ? 'ok' : 'bad', cone: testMoment.cone }]
                : []
              : coneStands.map((r) => ({ id: r.stand.id, rating: r.rating, cone: r.cone }))
          }
          thermalPaths={
            testing
              ? testMoment?.path && testMoment.thermal && testing.step === 'ready'
                ? [{ id: 'stand-test', phase: testMoment.thermal.phase, ends: testMoment.path.ends, pull: testMoment.thermal.pull, points: testMoment.path.points }]
                : []
              : showThermals && thermal
                ? coneStands.flatMap((r) => (r.thermal?.path ? [{ id: r.stand.id, phase: r.thermal.phase, ends: r.thermal.ends, pull: r.thermal.pull, points: r.thermal.path }] : []))
                : []
          }
          standTest={testing ? { spot: testing.spot, route: testing.step === 'route' ? [] : testing.route } : null}
          sightings={sightingViews}
          huntSpots={huntSpotViews}
          station={stationPin(station.info, station.now, now, station.hours)}
          stationUnlocked={stationUnlocked}
          onStationMoved={moveStation}
          onStationClick={() => openSideView('weather')}
          windFromDeg={testing && testMoment ? testMoment.hour.windFromDeg : (ratingHour?.windFromDeg ?? null)}
          selection={selection}
          interaction={testing?.step === 'spot' ? 'place' : testing?.step === 'route' ? 'draw' : mode.kind === 'placeSighting' ? 'place' : mode.kind === 'trailPick' ? 'draw' : mode.kind}
          draftPoints={testing?.step === 'route' ? testing.route : draftPoints}
          draftColor={testing?.step === 'route' ? STAND_TEST_DEER : draftColor}
          onMapClick={handleMapClick}
          onMapMenu={(position, at) => setMapMenu({ position, at })}
          onSelect={setSelection}
          onMarkerMoved={handleMarkerMoved}
          onAlignMarkerMoved={(index, position) => {
            if (!alignDraft) return;
            const points = alignDraft.points.map((p, i) => (i === index ? { ...p, map: position } : p));
            setAlignDraft({ ...alignDraft, points });
          }}
        />
        {mode.kind !== 'align' && (
          <MapToolbar
            disabled={mode.kind !== 'browse'}
            trailStyles={hub.settings.trailStyles}
            areaTypes={areaTypeList(hub.settings)}
            pinTypes={pinTypeList(hub.settings.customPinTypes)}
            onDrawProperty={() => startMode({ kind: 'draw', target: 'property' })}
            onDrawSection={() => startMode({ kind: 'draw', target: 'section' })}
            onDrawArea={(areaType) => startMode({ kind: 'draw', target: 'area', areaType })}
            onDrawTrail={(trailKind) => startMode({ kind: 'draw', target: 'trail', trailKind })}
            onPlaceMarker={(markerType) => startMode({ kind: 'place', markerType })}
            onImport={(file) => void handleImport(file)}
            onAddImage={(file) => void startAlignNew(file)}
          />
        )}
        {!hub.settings.gettingStartedHidden && mode.kind === 'browse' && !selection && !camerasOpen && !testing && (
          <GettingStarted
            onHide={() => hub.saveSettings({ ...hub.settings, gettingStartedHidden: true })}
            steps={[
              { id: 'property', label: 'Draw your property line', hint: 'Click each corner; or import a KML from Google Earth or onX', done: hub.properties.length > 0, onStart: () => startMode({ kind: 'draw', target: 'property' }) },
              { id: 'stand', label: 'Add your stands', hint: 'Then click where it is on the map', done: hub.markers.some(isStandMarker), onStart: () => startMode({ kind: 'place', markerType: 'stand' }) },
              { id: 'camp', label: 'Start the camp for family phones', hint: 'Phones send hunts and pins here on their own', done: !!hub.settings.camp, onStart: () => setSettingsOpen(true) },
              ...(isDesktop ? [{ id: 'cameras', label: 'Bring in trail camera photos', hint: 'Point it at the folder your SD cards go into', done: hub.photos.length > 0, onStart: () => openCamera(null) }] : []),
            ]}
          />
        )}
        {mapMenu && (
          <MapMenu
            at={mapMenu.at}
            position={[mapMenu.position[0], mapMenu.position[1]]}
            pinTypes={pinTypeList(hub.settings.customPinTypes)}
            onAddPin={(type) => {
              const record = placeMarkerAt(type, mapMenu.position);
              setMapMenu(null);
              setSelection({ kind: 'marker', id: record.id });
            }}
            onTestSpot={() => {
              const spot: [number, number] = [mapMenu.position[0], mapMenu.position[1]];
              setMapMenu(null);
              openSideView('forecast');
              setSelection(null);
              // The spot is placed; next comes the way deer come and go.
              setStandTest({ step: 'route', spot, route: [], standId: null });
            }}
            onClose={() => setMapMenu(null)}
          />
        )}
        <LayerPanel layers={layers} onChange={setLayers} settings={hub.settings} onChangeSettings={hub.saveSettings} open={layersOpen} onOpenChange={setLayersOpen} />
        {foodPlotWindow && (
          <FoodPlotWindow
            plots={foodPlots}
            nearStandIds={foodPlots.filter((p) => hub.markers.some((m) => isStandMarker(m) && !m.deletedAt && standNearPlot(m, p))).map((p) => p.id)}
            initialId={foodPlotWindow.initialId}
            onSaveArea={hub.saveArea}
            onAddTask={(text) => addWorkCard(text, null)}
            onOpenSoilTests={() => {
              setFoodPlotWindow(null);
              setSoilWindow({ initial: { kind: 'new' } });
            }}
            onShowOnMap={(area) => {
              setFoodPlotWindow(null);
              setSelection({ kind: 'area', id: area.id });
              mapRef.current?.fitTo(area.geometry, 0);
            }}
            onClose={() => setFoodPlotWindow(null)}
          />
        )}
        {soilWindow && (
          <SoilTestWindow
            areas={hub.areas}
            markers={hub.markers}
            initial={soilWindow.initial}
            onSaveArea={hub.saveArea}
            onAddField={(spots, name) => {
              const geometry = fieldAroundSpots(spots);
              const center: [number, number] = [spots.reduce((t, s) => t + s.lng, 0) / spots.length, spots.reduce((t, s) => t + s.lat, 0) / spots.length];
              const area: MapArea = { ...newRecordFields(), propertyId: propertyContaining(hub.properties, center)?.id ?? null, type: 'food_plot', name, geometry, notes: null };
              hub.saveArea(area);
              return area;
            }}
            onSaveMarkers={(markers) => markers.length && hub.mergeRecords({ markers })}
            onAddTask={(text) => addWorkCard(text, null)}
            onShowOnMap={(geometry, spots) => {
              setSoilWindow(null);
              const shape = geometry ?? (spots.length ? fieldAroundSpots(spots) : null);
              if (shape) mapRef.current?.fitTo(shape, 0);
            }}
            onClose={() => setSoilWindow(null)}
          />
        )}
        {posterBounds && (
          <PosterEditor
            data={posterData}
            initial={hub.settings.poster ?? null}
            startBounds={posterBounds}
            onSave={savePoster}
            onClose={() => setPosterBounds(null)}
          />
        )}
        {camerasOpen && (
          // Stays mounted (just hidden) while a new camera is pinned, so the import picks up where it was.
          <div className="camera-overlay" hidden={cameraPinName !== null}>
            <CameraView
              key={cameraFocus ?? 'all'}
              photos={hub.photos}
              cameras={hub.markers.filter((m) => m.type === 'camera')}
              allCameras={(hub.allData?.markers ?? []).filter((m) => m.type === 'camera')}
              places={photoPlaces}
              library={hub.settings.photoLibrary ?? null}
              onSetLibrary={(dir) => hub.saveSettings({ ...hub.settings, photoLibrary: dir })}
              onSavePhotos={hub.savePhotos}
              onPinNewCamera={(name) => {
                setCameraPinName(name);
                setNewCameraId(null);
                startMode({ kind: 'place', markerType: 'camera' });
              }}
              newCameraId={newCameraId}
              initialCamera={cameraFocus}
              newRecord={newRecordFields}
              buckNames={[
                ...new Set(
                  [
                    ...hub.reports.flatMap((r) => r.sightings.map((x) => x.buckName)),
                    ...hub.photos.flatMap((p) => (p.tally ?? []).map((t) => t.buckName)),
                  ].filter((n): n is string => !!n && n.trim() !== ''),
                ),
              ].sort()}
              onShowCamera={(id) => {
                setCamerasOpen(false);
                setSelection({ kind: 'marker', id });
                zoomTo({ kind: 'marker', id });
              }}
              onClose={() => setCamerasOpen(false)}
            />
          </div>
        )}
        {mode.kind === 'edit' && mode.target === 'trail' && editRings && (
          <LineEditBar
            title={editTitle}
            parts={editRings}
            canUndo={editHistory.length > 0 || lastCombine?.trailId === mode.id}
            onUndo={undoLineEdit}
            onCancel={cancelMode}
            onDone={finishEdit}
            onPick={(action) => {
              saveLineEdit();
              setDraftPoints([]);
              setEditRings(null);
              setEditHistory([]);
              setMode({ kind: 'trailPick', action, id: mode.id });
            }}
            onCombine={(feet) => {
              const record = saveLineEdit();
              if (record) combineTrails(record, feet);
            }}
          />
        )}
        {mode.kind === 'edit' && mode.target !== 'trail' && editRings && (
          <EditBar
            title={editTitle}
            rings={editRings}
            trails={[
              // The whole outline at once, and trails.
              ...(mode.target === 'property' ? [] : [{ id: 'fit', name: 'Fit inside the property line', group: OUTLINE_GROUP }]),
              ...nearTrails.map((t) => ({ ...t, group: TRAIL_GROUP })),
            ]}
            onFollowTrail={followTrailEdge}
            linkCorners={mode.target === 'area' || mode.target === 'section' ? linkCorners : undefined}
            onLinkCorners={setLinkCorners}
            canUndo={editHistory.length > 0}
            onUndo={undoEdit}
            onCancel={cancelMode}
            onDone={finishEdit}
          />
        )}
        {mode.kind === 'placeSighting' && (
          <div className="draw-bar">
            <span>
              {mode.step === 'from' ? (
                <>
                  1 of 3: click where you <strong>first saw</strong> it.
                </>
              ) : mode.step === 'in' ? (
                <>
                  2 of 3: click the <strong>closest</strong> it got to you.
                </>
              ) : (
                <>
                  3 of 3: click where it <strong>went</strong>.
                </>
              )}
            </span>
            {mode.step !== 'in' && <button onClick={() => placeSightingStep(null)}>Skip</button>}
            <button onClick={cancelMode}>Cancel</button>
          </div>
        )}
        {(mode.kind === 'draw' || mode.kind === 'place') && (
          <DrawBar
            kind={mode.kind === 'draw' ? 'draw' : 'place'}
            title={modeTitle}
            points={draftPoints}
            onUndo={() => setDraftPoints((points) => points.slice(0, -1))}
            onCancel={cancelMode}
            onFinish={() => finishDrawing()}
            onFitFinish={draftSticksOut ? () => finishDrawing(true) : undefined}
            minPoints={mode.kind === 'draw' && mode.target === 'trail' ? 2 : 3}
          />
        )}
        {mode.kind === 'trailPick' && (
          <div className="draw-bar line-edit">
            <div className="line-edit-title">
              {mode.action === 'split' ? (
                'Click the spot on the line where it should split. Click right at a T to unhook that branch.'
              ) : mode.action === 'trim' ? (
                draftPoints.length === 0 ? 'Click one end of the part to delete.' : 'Now click the other end of the part to delete.'
              ) : mode.otherId ? (
                <>
                  Join <strong>{hub.trails.find((t) => t.id === mode.otherId)?.name}</strong> into <strong>{hub.trails.find((t) => t.id === mode.id)?.name}</strong> as one line?
                </>
              ) : (
                'Click the line to join to this one.'
              )}
            </div>
            <div className="line-edit-tools">
              <button onClick={backToLineEdit} title="Esc">
                Cancel
              </button>
              {mode.otherId && (
                <button className="primary" onClick={confirmJoin} title="Enter">
                  Join
                </button>
              )}
            </div>
          </div>
        )}
        <UpdateBanner updater={update} hidden={mode.kind !== 'browse'} />
        {(notice || hub.saveError) && (
          <div className={`toast${hub.saveError ? ' error' : ''}`}>
            {hub.saveError ? `Save failed: ${hub.saveError}` : notice}
            {!hub.saveError && noticeAction && noticeAction.text === notice && (
              <button
                className="toast-action"
                onClick={() => {
                  noticeAction.run();
                  setNoticeAction(null);
                  setNotice(null);
                }}
              >
                {noticeAction.label}
              </button>
            )}
          </div>
        )}
      </main>
      <ConfirmHost />

      {alignDraft ? (
        <AlignPanel
          draft={alignDraft}
          saving={savingAlign}
          onChange={setAlignDraft}
          onSave={() => void saveAlign()}
          onCancel={endAlign}
        />
      ) : editingLine ? null : (
        selection && (
        <SelectionDetail
          selection={selection}
          hub={hub}
          forecast={forecast}
          forecastTime={forecastTime}
          measured={measured}
          now={now}
          layers={layers}
          autoOffline={autoOffline}
          photoPlaces={photoPlaces}
          weatherStatus={weatherStatus}
          openPlan={openPlan}
          lastCutAreaId={lastCut?.areaId ?? null}
          unlockedPinId={unlockedPinId}
          isStandMarker={isStandMarker}
          propertyName={propertyName}
          zoomTo={zoomTo}
          setSelection={setSelection}
          setOpenPlan={setOpenPlan}
          setUnlockedPinId={setUnlockedPinId}
          setSoilWindow={setSoilWindow}
          setFoodPlotWindow={setFoodPlotWindow}
          startEdit={startEdit}
          startRealign={startRealign}
          startReport={startReport}
          fillWeather={fillWeather}
          makeStandFromSpot={makeStandFromSpot}
          placeSighting={placeSighting}
          addPlan={addPlan}
          addWorkCard={addWorkCard}
          addStandCard={addStandCard}
          changeCard={changeCard}
          exportMap={exportMap}
          cutTargetsFor={cutTargetsFor}
          cutOut={cutOutOfNeighbors}
          undoCut={undoCut}
          testStand={testStand}
          openCamera={openCamera}
          onDeleted={offerUndo}
        />
        )
      )}
    </div>
  );

}

// A stand within about 150 yards (137 m) of a plot: inside it, or near one of its corners or edges.
function standNearPlot(stand: MapMarker, plot: MapArea): boolean {
  if (booleanIntersects({ type: 'Point', coordinates: [stand.lng, stand.lat] }, plot.geometry)) return true;
  const kx = 111_320 * Math.cos((stand.lat * Math.PI) / 180);
  const rings = plot.geometry.type === 'Polygon' ? plot.geometry.coordinates : plot.geometry.coordinates.flat();
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [a, b] = [ring[i], ring[i + 1]];
      const ax = (a[0] - stand.lng) * kx, ay = (a[1] - stand.lat) * 110_540;
      const bx = (b[0] - stand.lng) * kx, by = (b[1] - stand.lat) * 110_540;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      if (Math.hypot(ax + t * dx, ay + t * dy) <= 137) return true;
    }
  }
  return false;
}