import { useEffect, useRef } from 'react';

// Escape closes the topmost open thing: the last window, panel or dialog that
// opened. Each one registers while it's open; App's own Escape handling (cancel
// drawing, clear the selection, close a sidebar view) runs only when none is.
type Layer = { handle(): void };
const layers: Layer[] = [];
let listening = false;

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !layers.length) return;
  const target = event.target as HTMLElement | null;
  // Typing fields and anything that handles Escape itself keep it.
  if (target?.closest?.('input, textarea, select, [data-own-escape]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  layers[layers.length - 1].handle();
}

export function useEscape(active: boolean, handler: () => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    if (!listening) {
      // Capture, so the topmost layer answers before anything else listening.
      window.addEventListener('keydown', onKey, true);
      listening = true;
    }
    const layer: Layer = { handle: () => ref.current() };
    layers.push(layer);
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
    };
  }, [active]);
}
