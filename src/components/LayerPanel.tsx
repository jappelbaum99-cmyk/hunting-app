import { useState } from 'react';
import { SLOPE_CLASSES } from '@/map/slope';
import { ContourColorPicker } from '@/components/ContourColorPicker';
import { Icon } from '@/components/Icon';
import { MapLabelToggles } from '@/components/MapLabelToggles';
import { pinTypeList } from '@/lib/featureTypes';
import { useEscape } from '@/lib/useEscape';
import type { HubSettings } from '@/types/models';

import {
  BASE_MAPS,
  CONTOUR_OPTIONS,
  DEFAULT_LAYERS,
  LIDAR_STYLES,
  type BaseMapId,
  type ContourInterval,
  type LidarStyleId,
  type MapLayersState,
} from '@/map/layers';

interface LayerPanelProps {
  layers: MapLayersState;
  onChange(layers: MapLayersState): void;
  settings: HubSettings;
  onChangeSettings(settings: HubSettings): void;
  // Open state lives in App so search and Settings can open it.
  open: boolean;
  onOpenChange(open: boolean): void;
}

// Preview pictures for the map chooser: one USGS tile over Salem, MO
// (zoom 13, x 2013, y 3170) from each source.
const TILE_BBOX = '-10189972.3,4525071.3,-10185080.3,4529963.3';
const NAIP_THUMB = `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=${TILE_BBOX}&bboxSR=3857&imageSR=3857&size=160,160&format=jpg&f=image&renderingRule=`;
const THUMBNAILS: Record<BaseMapId, string> = {
  satellite: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/13/3170/2013',
  infrared: NAIP_THUMB + encodeURIComponent('{"rasterFunction":"FalseColorComposite"}'),
  greenness: NAIP_THUMB + encodeURIComponent('{"rasterFunction":"NDVI_Color"}'),
  topo: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/13/3170/2013',
  lidar: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=${TILE_BBOX}&bboxSR=3857&imageSR=3857&size=160,160&format=png&f=image&renderingRule=${encodeURIComponent('{"rasterFunction":"Hillshade Gray-Stretch"}')}`,
};

function LayersIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
      <path d="M12 3 2.5 8 12 13l9.5-5L12 3Z" />
      <path d="m2.5 12.5 9.5 5 9.5-5" />
      <path d="m2.5 16.5 9.5 5 9.5-5" opacity="0.6" />
    </svg>
  );
}

function Thumbnail({ id }: { id: BaseMapId }) {
  // The lidar server is often slow; fall back to a plain tile rather than a broken image.
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="tile-fallback" />;
  return <img src={THUMBNAILS[id]} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

// A small ⓘ that holds the longer explanation as a tooltip.
function Info({ text }: { text: string }) {
  return (
    <span className="layer-info" title={text} aria-label={text} role="img">
      ⓘ
    </span>
  );
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((v) => y.includes(v));
};

export function LayerPanel({ layers, onChange, settings, onChangeSettings, open, onOpenChange: setOpen }: LayerPanelProps) {
  useEscape(open, () => setOpen(false));
  const set = (patch: Partial<MapLayersState>) => onChange({ ...layers, ...patch });
  const showsLidar = layers.base === 'lidar' || layers.lidarBlend > 0;
  const photoSource = settings.photoSource ?? 'usgs';
  const aerial = settings.aerialPhotos ?? 'leafOff';

  // Reset puts the map layers back to how a new hub starts, shows every pin
  // type, and puts the labels back to the saved label default (or all on).
  const labelDefault = settings.labelDefault ?? { hiddenLabels: [], hiddenTypeLabels: [] };
  const layersAtDefault = (Object.keys(DEFAULT_LAYERS) as (keyof MapLayersState)[]).every((k) => (layers[k] ?? DEFAULT_LAYERS[k]) === DEFAULT_LAYERS[k]);
  const atDefault =
    layersAtDefault &&
    !(settings.hiddenPinTypes ?? []).length &&
    sameList(settings.hiddenLabels, labelDefault.hiddenLabels) &&
    sameList(settings.hiddenTypeLabels, labelDefault.hiddenTypeLabels);
  const resetAll = () => {
    onChange({ ...DEFAULT_LAYERS });
    onChangeSettings({
      ...settings,
      hiddenPinTypes: [],
      hiddenLabels: [...labelDefault.hiddenLabels],
      hiddenTypeLabels: [...labelDefault.hiddenTypeLabels],
    });
  };

  return (
    <div className="map-buttons">
      <button
        className={`layer-button${open ? ' active' : ''}`}
        onClick={() => setOpen(!open)}
        title="Choose map"
        aria-expanded={open}
      >
        <LayersIcon />
      </button>

      {open && (
        <div className="layer-card">
          <div className="layer-card-header">
            <h3>Choose Map</h3>
            <button className="icon" onClick={() => setOpen(false)} title="Close">
              <Icon name="close" size={16} />
            </button>
          </div>

          <section className="layer-section">
            <h4>Map</h4>
            <div className="map-tiles">
              {BASE_MAPS.map((b) => (
                <button key={b.id} className={`map-tile${layers.base === b.id ? ' active' : ''}`} onClick={() => set({ base: b.id })}>
                  <Thumbnail id={b.id} />
                  {b.label}
                </button>
              ))}
            </div>

            {layers.base === 'satellite' && (
              <div className="layer-sub">
                <div className="layer-row photo-source">
                  <span>Photos from</span>
                  <div className="segmented" role="group" aria-label="Photos from">
                    {(
                      [
                        ['usgs', 'USGS'],
                        ['esri', 'Esri'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        className={photoSource === id ? 'active' : ''}
                        aria-pressed={photoSource === id}
                        onClick={() => onChangeSettings({ ...settings, photoSource: id })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {photoSource === 'esri' ? (
                  <p className="hint">
                    Needs signal; not saved for offline.{' '}
                    <Info text="Esri World Imagery: often the sharpest or newest photos (in Missouri, the state's 6 inch ones). It loads straight from Esri, so it needs signal and can't be saved for offline use." />
                  </p>
                ) : (
                  <label className="layer-row">
                    <span>
                      Close-up{' '}
                      <Info
                        text={
                          aerial === 'leafOff'
                            ? "Missouri's 6 inch winter photos where a property's maps are saved; summer NAIP photos elsewhere."
                            : 'Summer NAIP photos with the trees leafed out.'
                        }
                      />
                    </span>
                    <select
                      value={aerial}
                      onChange={(e) => onChangeSettings({ ...settings, aerialPhotos: e.target.value as 'leafOff' | 'leafOn' })}
                      aria-label="Close-up photos"
                    >
                      <option value="leafOff">Leaf-off (winter)</option>
                      <option value="leafOn">Leaf-on (summer)</option>
                    </select>
                  </label>
                )}
              </div>
            )}

            {layers.base === 'infrared' && (
              <p className="hint">
                Living plants show red; bare ground and water blue-gray.{' '}
                <Info text="Bright red is green fields and food plots, darker red is cedars and pines. Bare ground and water are blue-gray. Shown from closer in; each part can take a while to come in." />
              </p>
            )}
            {layers.base === 'greenness' && (
              <p className="hint">
                Dark green is thick cover; orange and red are bare.{' '}
                <Info text="How green the plants were when the photo was taken: dark green is thick, growing cover, pale green is thin, orange and red are bare ground, roads and roofs, blue is water. Shown from closer in; this one is the slowest to come in." />
              </p>
            )}
            {layers.base === 'lidar' && (
              <div className="layer-sub">
                <label className="layer-row">
                  <span>Lidar style</span>
                  <select value={layers.lidarStyle} onChange={(e) => set({ lidarStyle: e.target.value as LidarStyleId })}>
                    {LIDAR_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>

          <section className="layer-section">
            <h4>Terrain</h4>
            {layers.base !== 'lidar' && (
              <>
                <label className="layer-row">
                  <span>
                    Lidar blend <Info text="Lidar hillshade laid over the map, so ridges, draws and benches show through the photos." />
                  </span>
                  <span className="slider-value">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={layers.lidarBlend}
                      onChange={(e) => set({ lidarBlend: Number(e.target.value) })}
                      aria-label="Lidar blend"
                    />
                    <output>{layers.lidarBlend > 0 ? `${Math.round(layers.lidarBlend * 100)}%` : 'Off'}</output>
                  </span>
                </label>
                {showsLidar && (
                  <label className="layer-row layer-sub">
                    <span>Lidar style</span>
                    <select value={layers.lidarStyle} onChange={(e) => set({ lidarStyle: e.target.value as LidarStyleId })}>
                      {LIDAR_STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            <label className="layer-row">
              <span>
                Contours <Info text="Contour lines show when zoomed in close." />
              </span>
              <select value={layers.contours} onChange={(e) => set({ contours: e.target.value as ContourInterval })}>
                {CONTOUR_OPTIONS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {layers.contours !== 'off' && (
              <div className="layer-sub">
                <label className="layer-row">
                  <span>Strength</span>
                  <span className="slider-value">
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={layers.contourOpacity}
                      onChange={(e) => set({ contourOpacity: Number(e.target.value) })}
                      aria-label="Contour strength"
                    />
                    <output>{Math.round(layers.contourOpacity * 100)}%</output>
                  </span>
                </label>
                <div className="layer-row contour-color-row">
                  <span>Color</span>
                  <ContourColorPicker value={settings.contourColor ?? null} onChange={(contourColor) => onChangeSettings({ ...settings, contourColor })} />
                </div>
              </div>
            )}

            <label className="check">
              <input type="checkbox" checked={layers.slope} onChange={(e) => set({ slope: e.target.checked })} />
              <span>Slope shading</span>
              <Info text="Ground colored by how steep it is. Flats and benches (green) are where deer often bed and travel. Shows from zoom 11 in." />
            </label>
            {layers.slope && (
              <div className="layer-sub">
                <label className="layer-row">
                  <span>Strength</span>
                  <span className="slider-value">
                    <input
                      type="range"
                      min={0.1}
                      max={0.9}
                      step={0.05}
                      value={layers.slopeOpacity}
                      onChange={(e) => set({ slopeOpacity: Number(e.target.value) })}
                      aria-label="Slope shading strength"
                    />
                    <output>{Math.round(layers.slopeOpacity * 100)}%</output>
                  </span>
                </label>
                <ul className="slope-legend">
                  {SLOPE_CLASSES.map((c) => (
                    <li key={c.label}>
                      <span className="slope-swatch" style={{ background: c.color }} />
                      {c.label}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <label className="check">
              <input type="checkbox" checked={layers.terrain} onChange={(e) => set({ terrain: e.target.checked })} />
              <span>3D terrain</span>
              <Info text="Tilt and turn with the right mouse button (or Ctrl + drag). Turn it off to go back to flat." />
            </label>
            {layers.terrain && (
              <div className="layer-sub">
                <label className="layer-row">
                  <span>Hill height</span>
                  <span className="slider-value">
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.5}
                      value={layers.terrainHeight}
                      onChange={(e) => set({ terrainHeight: Number(e.target.value) })}
                      aria-label="Hill height"
                    />
                    <output>{layers.terrainHeight}×</output>
                  </span>
                </label>
              </div>
            )}
          </section>

          <section className="layer-section">
            <h4>Hunting</h4>
            <label className="check">
              <input type="checkbox" checked={layers.shading !== false} onChange={(e) => set({ shading: e.target.checked })} />
              <span>Area shading</span>
              <Info text="The colored fill inside properties, sections and areas. Their outlines stay." />
            </label>
            <label className="check">
              <input type="checkbox" checked={layers.sightings} onChange={(e) => set({ sightings: e.target.checked })} />
              <span>Deer sightings</span>
              <Info text="Arrows for the deer seen on hunt reports." />
            </label>
            <label className="check">
              <input type="checkbox" checked={layers.huntSpots} onChange={(e) => set({ huntSpots: e.target.checked })} />
              <span>Hunt spots (off-stand)</span>
              <Info text="Spots hunted from that aren't stands, like a tree or a climber, from hunt reports." />
            </label>
          </section>

          <section className="layer-section">
            <h4>Pins &amp; labels</h4>
            <details className="layer-labels">
              <summary>Pins on the map</summary>
              <div className="label-toggles">
                <div className="label-toggle-actions">
                  <button onClick={() => onChangeSettings({ ...settings, hiddenPinTypes: [] })}>Show all</button>
                </div>
                {pinTypeList(settings.customPinTypes).map((t) => (
                  <label className="check" key={t.id}>
                    <input
                      type="checkbox"
                      checked={!(settings.hiddenPinTypes ?? []).includes(t.id)}
                      onChange={(e) =>
                        onChangeSettings({
                          ...settings,
                          hiddenPinTypes: e.target.checked ? (settings.hiddenPinTypes ?? []).filter((x) => x !== t.id) : [...(settings.hiddenPinTypes ?? []), t.id],
                        })
                      }
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
                <p className="hint">Turn a whole group off, like trail cameras or rubs. A selected pin still shows.</p>
              </div>
            </details>

            <details className="layer-labels">
              <summary>Map labels</summary>
              <MapLabelToggles settings={settings} onChange={onChangeSettings} />
            </details>
          </section>

          <button className="layer-reset" onClick={resetAll} disabled={atDefault} title="Map layers back to how they start, every pin type shown, and labels back to your saved default.">
            Reset map view to defaults
          </button>
        </div>
      )}
    </div>
  );
}
