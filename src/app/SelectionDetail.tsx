import booleanIntersects from '@turf/boolean-intersects';

import { CameraPhotosInfo } from '@/components/CameraPhotosInfo';
import { CameraPlaceField } from '@/components/CameraPlaceField';
import { DetailPanel } from '@/components/DetailPanel';
import { OfflineField } from '@/components/OfflineField';
import { PlanEditor, type MeasuredHere } from '@/components/PlanEditor';
import { ReportPanel } from '@/components/ReportPanel';
import { SectionPanel } from '@/components/SectionPanel';
import { StandBoardField } from '@/components/StandBoardField';
import { StandCareField } from '@/components/StandCareField';
import { StandHistory } from '@/components/StandHistory';
import { ThermalTimeline } from '@/components/ThermalTimeline';
import { useHubData, type Collection } from '@/data/HubDataProvider';
import { pinTypeInfo, pinTypeList } from '@/lib/featureTypes';
import type { Places } from '@/lib/photoPlaces';
import { newPlan, plansFor, type PlanPlace } from '@/lib/plans';
import { areaTypeList, categoryStyle, propertyColor } from '@/lib/styles';
import { terrainAt, thermalDay } from '@/lib/thermals';
import { trailTypeStyle } from '@/lib/trails';
import type { Forecast } from '@/lib/weather';
import { elevationAt } from '@/map/elevation';
import type { MapLayersState } from '@/map/layers';
import type { useAutoOffline } from '@/map/useAutoOffline';
import type { ActionItem, HuntReport, MapArea, MapImageOverlay, MapMarker, MarkerType, Selection } from '@/types/models';

type EditTarget = 'property' | 'section' | 'area' | 'trail';
type OpenPlan = { place: PlanPlace; planId: string };

export interface SelectionDetailProps {
  selection: Selection;
  hub: ReturnType<typeof useHubData>;
  forecast: Forecast | null;
  forecastTime: number | null;
  measured: MeasuredHere | null;
  now: number;
  layers: MapLayersState;
  autoOffline: ReturnType<typeof useAutoOffline>;
  photoPlaces: Places;
  weatherStatus: Record<string, string>;
  openPlan: OpenPlan | null;
  // The area whose last "cut out of the areas around it" can be undone.
  lastCutAreaId: string | null;
  unlockedPinId: string | null;
  isStandMarker(m: MapMarker): boolean;
  propertyName(id: string | null): string | null;
  zoomTo(target: Selection): void;
  setSelection(next: Selection | null): void;
  setOpenPlan(next: OpenPlan | null): void;
  setUnlockedPinId(id: string | null): void;
  setSoilWindow(next: { initial: { kind: 'test'; areaId: string; testId: string } | null }): void;
  setFoodPlotWindow(next: { initialId: string | null }): void;
  startEdit(target: EditTarget, id: string): void;
  startRealign(overlay: MapImageOverlay): void;
  startReport(standId: string | null): void;
  fillWeather(report: HuntReport): Promise<unknown>;
  makeStandFromSpot(report: HuntReport, type: MarkerType): void;
  placeSighting(report: HuntReport, sightingId: string): void;
  addPlan(place: PlanPlace, kind: Parameters<typeof newPlan>[1]): void;
  addWorkCard(text: string, propertyId: string | null): void;
  // Adds a card for one stand, and changes a card the way the board does.
  addStandCard(stand: MapMarker, text: string, todo: boolean): void;
  changeCard(item: ActionItem): void;
  exportMap(propertyId: string | null): Promise<unknown>;
  cutTargetsFor(record: MapArea): { area: MapArea; geometry: unknown }[];
  cutOut(record: MapArea): void;
  undoCut(): void;
  testStand(stand: MapMarker): void;
  openCamera(id: string): void;
  // After a delete, so App can offer Undo.
  onDeleted(collection: Collection, id: string, name: string): void;
}

// The panel for whatever is selected on the map: a plan open on its place, a
// hunt, or a property, section, area, trail, image or pin.
export function SelectionDetail(props: SelectionDetailProps) {
  const { selection, hub, forecast, forecastTime, now, layers, autoOffline, photoPlaces, weatherStatus, openPlan, lastCutAreaId, unlockedPinId } = props;
  const { isStandMarker, propertyName, zoomTo, setSelection, setOpenPlan, setUnlockedPinId, setSoilWindow, setFoodPlotWindow, startEdit, startRealign, startReport } = props;
  const { fillWeather, makeStandFromSpot, placeSighting, addPlan, addWorkCard, exportMap, cutTargetsFor, cutOut, undoCut, testStand, openCamera, onDeleted } = props;
  const common = {
    onZoom: () => zoomTo(selection),
    onClose: () => setSelection(null),
  };
  if (openPlan && openPlan.place.kind === selection.kind && openPlan.place.id === selection.id) {
    const plan = hub.plans.find((p) => p.id === openPlan.planId && !p.deletedAt);
    const place = selection.kind === 'section' ? hub.sections.find((r) => r.id === selection.id) : hub.areas.find((r) => r.id === selection.id);
    if (plan && place) {
      return (
        <PlanEditor
          plan={plan}
          placeName={place.name || (selection.kind === 'section' ? 'Section' : 'Area')}
          placeLabel={selection.kind}
          forecast={forecast}
          measured={props.measured}
          now={now}
          onChange={hub.savePlan}
          onDelete={hub.deletePlan}
          onBack={() => setOpenPlan(null)}
          {...common}
        />
      );
    }
  }
  if (selection.kind === 'report') {
    const record = hub.reports.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <ReportPanel
        report={record}
        stands={hub.markers.filter(isStandMarker)}
        weatherStatus={weatherStatus[record.id] ?? 'idle'}
        onChange={hub.saveReport}
        onFillWeather={() => void fillWeather(record)}
        spotTypes={pinTypeList(hub.settings.customPinTypes).filter((t) => t.huntingSpot)}
        onMakeStand={(type) => makeStandFromSpot(record, type)}
        onPlaceSighting={(sightingId) => placeSighting(record, sightingId)}
        onStandPicked={(id) => {
          if (id) zoomTo({ kind: 'marker', id });
        }}
        hunterName={hub.settings.camp?.hunter ?? null}
        onDelete={() => {
          hub.deleteReport(record.id);
          onDeleted('reports', record.id, 'this hunt');
          setSelection(null);
        }}
        {...common}
      />
    );
  }
  if (selection.kind === 'section') {
    const record = hub.sections.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <SectionPanel
        section={record}
        onEditShape={() => startEdit('section', record.id)}
        plans={plansFor(hub.plans, { kind: 'section', id: record.id })}
        propertyName={propertyName(record.propertyId)}
        onChange={hub.saveSection}
        onDelete={() => {
          hub.deleteSection(record.id);
          onDeleted('sections', record.id, record.name);
          setSelection(null);
        }}
        onAddPlan={(kind) => addPlan({ kind: 'section', id: record.id }, kind)}
        onOpenPlan={(id) => setOpenPlan({ place: { kind: 'section', id: record.id }, planId: id })}
        {...common}
      />
    );
  }
  if (selection.kind === 'overlay') {
    const record = hub.overlays.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <DetailPanel
        kind="overlay"
        record={record}
        propertyName={null}
        onChange={hub.saveOverlay}
        onRealign={() => startRealign(record)}
        onDelete={() => {
          hub.deleteOverlay(record.id);
          onDeleted('overlays', record.id, record.name);
          setSelection(null);
        }}
        {...common}
      />
    );
  }
  if (selection.kind === 'trail') {
    const record = hub.trails.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <DetailPanel
        kind="trail"
        record={record}
        onEditShape={() => startEdit('trail', record.id)}
        propertyName={propertyName(record.propertyId)}
        defaultColor={trailTypeStyle(record.kind, hub.settings.trailStyles).color}
        trailStyles={hub.settings.trailStyles}
        onChange={hub.saveTrail}
        onDelete={() => {
          hub.deleteTrail(record.id);
          onDeleted('trails', record.id, record.name);
          setSelection(null);
        }}
        {...common}
      />
    );
  }
  if (selection.kind === 'property') {
    const record = hub.properties.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <DetailPanel
        kind="property"
        record={record}
        onEditShape={() => startEdit('property', record.id)}
        propertyName={null}
        defaultColor={propertyColor(null, hub.settings)}
        onChange={hub.saveProperty}
        onShare={() => void exportMap(record.id)}
        offlineField={
          <OfflineField
            key={record.id}
            property={record}
            layers={layers}
            radiusM={hub.settings.offlineRadiusM}
            auto={autoOffline}
            onDownloaded={(offline) => hub.patchProperty(record.id, { offline })}
          />
        }
        onDelete={() => {
          hub.deleteProperty(record.id);
          onDeleted('properties', record.id, record.name);
          setSelection(null);
        }}
        {...common}
      />
    );
  }
  if (selection.kind === 'area') {
    const record = hub.areas.find((r) => r.id === selection.id);
    if (!record) return null;
    return (
      <DetailPanel
        kind="area"
        record={record}
        onEditShape={() => startEdit('area', record.id)}
        areaTypes={areaTypeList(hub.settings)}
        propertyName={propertyName(record.propertyId)}
        onChange={hub.saveArea}
        soilSamples={hub.markers.filter((m) => m.type === 'soil_sample' && (m.sampleOf === record.id || (!m.sampleOf && booleanIntersects({ type: 'Point', coordinates: [m.lng, m.lat] }, record.geometry))))}
        onAddTask={(text) => addWorkCard(text, record.propertyId)}
        onOpenSoilTests={(testId) => setSoilWindow({ initial: testId ? { kind: 'test', areaId: record.id, testId } : null })}
        onOpenFoodPlot={() => setFoodPlotWindow({ initialId: record.id })}
        cutTargets={cutTargetsFor(record).map(({ area }) => area.name || 'an area')}
        onCutOut={() => cutOut(record)}
        onUndoCut={lastCutAreaId === record.id ? undoCut : undefined}
        plans={plansFor(hub.plans, { kind: 'area', id: record.id })}
        onAddPlan={(kind) => addPlan({ kind: 'area', id: record.id }, kind)}
        onOpenPlan={(id) => setOpenPlan({ place: { kind: 'area', id: record.id }, planId: id })}
        onDelete={() => {
          hub.deleteArea(record.id);
          onDeleted('areas', record.id, record.name);
          setSelection(null);
        }}
        {...common}
      />
    );
  }
  const record = hub.markers.find((r) => r.id === selection.id);
  if (!record) return null;
  return (
    <DetailPanel
      kind="marker"
      record={record}
      pinTypes={pinTypeList(hub.settings.customPinTypes)}
      unlocked={unlockedPinId === record.id}
      onToggleLock={() => setUnlockedPinId(unlockedPinId === record.id ? null : record.id)}
      onLogHunt={isStandMarker(record) ? () => startReport(record.id) : undefined}
      onTestSpot={
        isStandMarker(record)
          ? () => testStand(record)
          : undefined
      }
      board={
        isStandMarker(record) ? (
          <StandBoardField key={`board-${record.id}`} standId={record.id} items={hub.actionItems} onAdd={(text, todo) => props.addStandCard(record, text, todo)} onChange={props.changeCard} />
        ) : undefined
      }
      care={
        isStandMarker(record) ? (
          <StandCareField
            key={`care-${record.id}`}
            stand={record}
            typeLabel={pinTypeInfo(record.type, hub.settings.customPinTypes).label}
            markers={hub.markers}
            onChange={hub.saveMarker}
            onCopy={(stands) => stands.forEach(hub.saveMarker)}
          />
        ) : undefined
      }
      thermals={(() => {
        // The stand's own thermal day, once the forecast and its lidar are in.
        if (!isStandMarker(record) || !forecast || elevationAt(record.lng, record.lat) === null) return null;
        const day = thermalDay(forecast, forecastTime ?? now, terrainAt([record.lng, record.lat], elevationAt));
        return day ? <ThermalTimeline day={day} time={forecastTime ?? now} /> : null;
      })()}
      history={
        isStandMarker(record) ? (
          <StandHistory reports={hub.reports.filter((r) => r.standId === record.id)} onPickReport={(id) => setSelection({ kind: 'report', id })} />
        ) : record.type === 'camera' ? (
          <>
            <CameraPlaceField
              camera={record}
              places={photoPlaces}
              photos={hub.photos.filter((p) => p.cameraId === record.id)}
              onSaveCamera={hub.saveMarker}
              onSavePhotos={hub.savePhotos}
            />
            <CameraPhotosInfo
              photos={hub.photos.filter((p) => p.cameraId === record.id)}
              onOpen={() => openCamera(record.id)}
            />
          </>
        ) : undefined
      }
      propertyName={propertyName(record.propertyId)}
      defaultColor={categoryStyle(record.type, hub.settings).color}
      onChange={hub.saveMarker}
      onDelete={() => {
        hub.deleteMarker(record.id);
        onDeleted('markers', record.id, record.name);
        setSelection(null);
      }}
      {...common}
    />
  );
}
