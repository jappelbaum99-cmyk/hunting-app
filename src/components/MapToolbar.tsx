import { useEffect, useRef, type MouseEvent, type CSSProperties } from 'react';

import { IMAGE_ACCEPT } from '@/data/images';
import { AreaBadge } from '@/components/AreaBadge';
import type { PinTypeView } from '@/lib/featureTypes';
import { IMPORT_ACCEPT } from '@/lib/importGeo';
import type { AreaTypeView } from '@/lib/styles';
import { TRAIL_KINDS, trailTypeStyle } from '@/lib/trails';
import type { AreaType, HubSettings, MarkerType, TrailKind } from '@/types/models';

interface MapToolbarProps {
  disabled: boolean;
  // Built-in and custom area types, as set in Settings.
  areaTypes: AreaTypeView[];
  onDrawProperty(): void;
  onDrawSection(): void;
  onDrawArea(type: AreaType): void;
  onPlaceMarker(type: MarkerType): void;
  onDrawTrail(kind: TrailKind): void;
  trailStyles: HubSettings['trailStyles'];
  pinTypes: PinTypeView[];
  onImport(file: File): void;
  onAddImage(file: File): void;
}

export function MapToolbar(props: MapToolbarProps) {
  const { disabled, onDrawProperty, onDrawSection, onDrawArea, onPlaceMarker, onImport, onAddImage } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);

  // An open menu closes when you click anywhere else (the sidebar, the map, a
  // panel) or press Esc. Capture phase, so the map's own click handling can't
  // swallow it first.
  useEffect(() => {
    const closeAll = (except: Element | null) => {
      for (const menu of toolbar.current?.querySelectorAll('details[open]') ?? []) if (menu !== except) menu.removeAttribute('open');
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      closeAll(target?.closest('.map-toolbar details') ?? null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Closes the <details> dropdown after picking an option.
  const pick = (event: MouseEvent, action: () => void) => {
    event.currentTarget.closest('details')?.removeAttribute('open');
    action();
  };

  return (
    <div className="map-toolbar" ref={toolbar}>
      {/* Everything for getting a property line onto the map. Sharing a name
          means only one of these menus is open at a time. */}
      <details className="dropdown" name="map-menu">
        <summary className={disabled ? 'disabled' : ''}>Property ▾</summary>
        <div className="dropdown-menu wide">
          <button onClick={(e) => pick(e, onDrawProperty)}>
            <span className="menu-text">
              <span>Draw property</span>
              <span className="menu-hint">Click each corner of the property line</span>
            </span>
          </button>
          <button onClick={(e) => pick(e, onDrawSection)}>
            <span className="menu-text">
              <span>Draw section</span>
              <span className="menu-hint">A named part of the property, like North Ridge, for burn and timber plans</span>
            </span>
          </button>
          <button onClick={(e) => pick(e, () => fileInput.current?.click())}>
            <span className="menu-text">
              <span>Import KML/GPX</span>
              <span className="menu-hint">Boundaries and waypoints from Google Earth, onX, a survey…</span>
            </span>
          </button>
          <button onClick={(e) => pick(e, () => imageInput.current?.click())}>
            <span className="menu-text">
              <span>Add map image</span>
              <span className="menu-hint">Line up a parcel map screenshot, then trace it</span>
            </span>
          </button>
        </div>
      </details>

      <details className="dropdown" name="map-menu">
        <summary className={disabled ? 'disabled' : ''}>Draw area ▾</summary>
        <div className="dropdown-menu">
          {props.areaTypes.map((type) => (
            <button key={type.id} onClick={(e) => pick(e, () => onDrawArea(type.id))}>
              <AreaBadge type={type} />
              {type.label}
            </button>
          ))}
        </div>
      </details>

      <details className="dropdown" name="map-menu">
        <summary className={disabled ? 'disabled' : ''}>Draw trail ▾</summary>
        <div className="dropdown-menu">
          {(Object.keys(TRAIL_KINDS) as TrailKind[]).map((kind) => {
            const style = trailTypeStyle(kind, props.trailStyles);
            return (
              <button key={kind} onClick={(e) => pick(e, () => props.onDrawTrail(kind))}>
                <span className={`swatch line ${style.pattern}`} style={{ '--line': style.color, borderTopWidth: Math.max(2, style.px) } as CSSProperties} />
                {TRAIL_KINDS[kind].label}
              </button>
            );
          })}
        </div>
      </details>

      <details className="dropdown" name="map-menu">
        <summary className={disabled ? 'disabled' : ''}>Add pin ▾</summary>
        <div className="dropdown-menu">
          {props.pinTypes.map((type) => (
            <button key={type.id} onClick={(e) => pick(e, () => onPlaceMarker(type.id))}>
              <span className="swatch round" style={{ background: type.color }} />
              {type.label}
            </button>
          ))}
        </div>
      </details>

      <input
        ref={fileInput}
        type="file"
        accept={IMPORT_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onImport(file);
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onAddImage(file);
        }}
      />
    </div>
  );
}
