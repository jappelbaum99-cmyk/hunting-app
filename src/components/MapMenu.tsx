import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { useEscape } from '@/lib/useEscape';
import type { PinTypeView } from '@/lib/featureTypes';

// The map's right-click menu: put a pin right there, test the spot as a stand,
// or copy where it is. Closes on Escape, a click elsewhere, or a pick.
export function MapMenu(props: {
  at: { x: number; y: number };
  position: [number, number];
  pinTypes: PinTypeView[];
  onAddPin(type: string): void;
  onTestSpot(): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [allPins, setAllPins] = useState(false);
  const [copied, setCopied] = useState(false);
  useEscape(true, props.onClose);
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) props.onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [props]);

  // The usual ones first; the rest behind "More pins".
  const QUICK = ['stand', 'blind', 'camera'];
  const quick = props.pinTypes.filter((t) => QUICK.includes(t.id));
  const rest = props.pinTypes.filter((t) => !QUICK.includes(t.id));
  const [lng, lat] = props.position;
  const coords = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

  // Kept on screen: flips left or up near the right or bottom edge.
  const style: CSSProperties = { left: props.at.x, top: props.at.y };
  if (props.at.x > window.innerWidth - 240) style.transform = 'translateX(-100%)';
  if (props.at.y > window.innerHeight - 320) style.transform = `${style.transform ?? ''} translateY(-100%)`;

  const pinButton = (t: PinTypeView) => (
    <button key={t.id} role="menuitem" onClick={() => props.onAddPin(t.id)}>
      <span className="swatch round" style={{ background: t.color }} />
      Add {t.label.toLowerCase()} here
    </button>
  );

  return (
    <div className="map-menu" ref={ref} role="menu" style={style} onContextMenu={(e) => e.preventDefault()}>
      {quick.map(pinButton)}
      {allPins ? (
        rest.map(pinButton)
      ) : (
        <button role="menuitem" onClick={() => setAllPins(true)}>
          <span className="swatch round" />
          More pins…
        </button>
      )}
      <hr />
      <button role="menuitem" onClick={props.onTestSpot}>
        Test this spot as a stand
      </button>
      <button
        role="menuitem"
        onClick={() => {
          void navigator.clipboard.writeText(coords).then(() => {
            setCopied(true);
            setTimeout(props.onClose, 700);
          });
        }}
      >
        {copied ? 'Copied' : `Copy ${coords}`}
      </button>
    </div>
  );
}
